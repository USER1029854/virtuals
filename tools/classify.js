const { call, rpc, ethers } = require("./chain.js");
const https = require("https");
const { ProxyAgent } = require("undici");
const KEY = "R6PYYNEX4CNFAXX4YX3K8W4NXSBGGG4QGJ";

async function esGet(chainid, params) {
  const u = new URL("https://api.etherscan.io/v2/api");
  u.searchParams.set("chainid", chainid);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("apikey", KEY);
  const res = await fetch(u.toString());
  return res.json();
}

async function classify(chainid, addr) {
  const code = await rpc(chainid, "eth_getCode", [addr, "latest"]);
  const isContract = code && code !== "0x";
  const out = { chain: chainid, address: addr, isContract, codeSize: isContract ? (code.length - 2) / 2 : 0 };
  if (isContract) {
    const j = await esGet(chainid, { module: "contract", action: "getsourcecode", address: addr });
    const r = (j.result && j.result[0]) || {};
    out.name = r.ContractName || null;
    out.verified = !!(r.SourceCode && r.SourceCode.length);
    out.proxy = r.Proxy;
    out.implementation = r.Implementation || null;
    out.compiler = r.CompilerVersion || null;
  }
  return out;
}

const ETH = [
  ["endpoint", "0x1a44076050125825900e736c501f859c50fE728c"],
  ["sendUln302", "0xbB2Ea70C9E858123480642Cf96acbcCE1372dCe1"],
  ["receiveUln302", "0xc02Ab410f0734EFa3F14628780e6e695156024C2"],
  ["executor", "0x173272739Bd7Aa6e4e214714048a9fE699453059"],
  ["dvn1_lzlabs", "0x589dEDbD617e0CBcB916A9223F4d1300c294236b"],
  ["dvn2", "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc"],
  ["blockedLibrary", "0x1ccBf0db9C192d969de57E25B3fF09A25bb1D862"],
  ["eth_owner_delegate", "0x1B24eea1585375ab78efA5baAF4111B83bdCae2c"],
  ["eth_multisig_ctorOwner", "0x7a37945bF6c4a3A9454c4c808080Ba6063304590"],
];
const BSCADDR = [
  ["bsc_owner", "0xd18d0d81b640ec77dAda51eA2178659e835caaa5"],
  ["bsc_multisig", "0xFA990268D84EC8C4ee792B15E607C872168482Fb"],
];

(async () => {
  const result = { ethereum: {}, bsc: {} };
  for (const [label, addr] of ETH) { result.ethereum[label] = await classify(1, addr); }
  for (const [label, addr] of BSCADDR) { result.bsc[label] = await classify(56, addr); }

  // BSC routing + ULN for reverse path (BSC<-ETH governs mints on BSC)
  const OFT = "0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9";
  const EP = "0x1a44076050125825900e736c501f859c50fE728c";
  const ETHEID = 30101;
  const abi = ethers.AbiCoder.defaultAbiCoder();
  const g = async (to, sig, args) => { try { return await call(56, to, sig, args); } catch (e) { return "ERR:" + e.message.slice(0, 60); } };
  const bscRouting = {
    delegate: await g(EP, "delegates(address)->(address)", [OFT]),
    eid: (await g(EP, "eid()->(uint32)", [])).toString?.() ?? await g(EP, "eid()->(uint32)", []),
    sendLib: await g(EP, "getSendLibrary(address,uint32)->(address)", [OFT, ETHEID]),
    isDefaultSend: await g(EP, "isDefaultSendLibrary(address,uint32)->(bool)", [OFT, ETHEID]),
  };
  const recv = await call(56, EP, "getReceiveLibrary(address,uint32)->(address,bool)", [OFT, ETHEID]).catch(() => ["ERR", null]);
  bscRouting.recvLib = recv[0]; bscRouting.recvIsDefault = recv[1];
  result.bsc_routing = bscRouting;

  // ULN config on BSC send lib (BSC->ETH) and recv lib (BSC<-ETH)
  const ULN_T = "tuple(uint64,uint8,uint8,uint8,address[],address[])";
  async function uln(to) {
    const sel = ethers.id("getUlnConfig(address,uint32)").slice(0, 10);
    const data = sel + abi.encode(["address", "uint32"], [OFT, ETHEID]).slice(2);
    const raw = await rpc(56, "eth_call", [{ to, data }, "latest"]);
    try { const d = abi.decode([ULN_T], raw)[0]; return { confirmations: d[0].toString(), requiredDVNCount: d[1].toString(), optionalDVNCount: d[2].toString(), optionalThreshold: d[3].toString(), requiredDVNs: d[4], optionalDVNs: d[5] }; }
    catch (e) { return "ERR:" + e.message.slice(0, 60); }
  }
  async function exe(to) {
    const sel = ethers.id("getExecutorConfig(address,uint32)").slice(0, 10);
    const data = sel + abi.encode(["address", "uint32"], [OFT, ETHEID]).slice(2);
    const raw = await rpc(56, "eth_call", [{ to, data }, "latest"]);
    try { const d = abi.decode(["tuple(uint32,address)"], raw)[0]; return { maxMessageSize: d[0].toString(), executor: d[1] }; } catch (e) { return "ERR"; }
  }
  if (bscRouting.sendLib && bscRouting.sendLib.startsWith("0x")) { result.bsc_sendUln = await uln(bscRouting.sendLib); result.bsc_executor = await exe(bscRouting.sendLib); }
  if (bscRouting.recvLib && bscRouting.recvLib.startsWith("0x")) { result.bsc_recvUln = await uln(bscRouting.recvLib); }

  require("fs").writeFileSync("classify_dump.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch(e => { console.error("FATAL", e); process.exit(1); });
