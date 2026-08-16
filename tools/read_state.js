const { call, rpc, ethers } = require("./chain.js");
const fs = require("fs");

const OFT = "0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9";
const CTOR_OWNER = "0x7a37945bf6c4a3a9454c4c808080ba6063304590";

// LayerZero V2 endpoint IDs
const EID = { ethereum: 30101, bsc: 30102, base: 30184, arbitrum: 30110, optimism: 30111, polygon: 30109 };

async function readOFT(chainid, label) {
  const o = { chain: chainid, label };
  const g = async (sig, args = []) => { try { const r = await call(chainid, OFT, sig, args); return typeof r === "bigint" ? r.toString() : r; } catch (e) { return "ERR:" + e.message.slice(0, 80); } };
  o.name = await g("name()->(string)");
  o.symbol = await g("symbol()->(string)");
  o.decimals = await g("decimals()->(uint8)");
  o.totalSupply = await g("totalSupply()->(uint256)");
  o.MAX_SUPPLY = await g("MAX_SUPPLY()->(uint256)");
  o.supplyAllChains = await g("supplyAllChains()->(uint256)");
  o.owner = await g("owner()->(address)");
  o.multisig = await g("multisig()->(address)");
  o.transferAllowedTime = await g("transferAllowedTime()->(uint256)");
  o.ETA = await g("ETA()->(uint256)");
  o.areTransfersAllowed = await g("areTransfersAllowed()->(bool)");
  o.endpoint = await g("endpoint()->(address)");
  o.decimalConversionRate = await g("decimalConversionRate()->(uint256)");
  o.sharedDecimals = await g("sharedDecimals()->(uint8)");
  o.msgInspector = await g("msgInspector()->(address)");
  // peers
  o.peers = {};
  for (const [name, eid] of Object.entries(EID)) {
    o.peers[`${name}(${eid})`] = await g("peers(uint32)->(bytes32)", [eid]);
  }
  // minter / whitelist checks
  o.isMinter = {};
  o.isWhitelisted = {};
  for (const a of [CTOR_OWNER, o.owner, o.multisig, OFT]) {
    o.isMinter[a] = await g("isMinter(address)->(bool)", [a]);
    o.isWhitelisted[a] = await g("isWhitelisted(address)->(bool)", [a]);
  }
  return o;
}

async function readEndpoint(chainid, endpoint) {
  const e = { chain: chainid, endpoint };
  const g = async (sig, args = []) => { try { const r = await call(chainid, endpoint, sig, args); return typeof r === "bigint" ? r.toString() : r; } catch (ex) { return "ERR:" + ex.message.slice(0, 80); } };
  e.eid = await g("eid()->(uint32)");
  e.delegate = await g("delegates(address)->(address)", [OFT]);
  e.lzToken = await g("lzToken()->(address)");
  e.nativeToken = await g("nativeToken()->(address)");
  e.blockedLibrary = await g("blockedLibrary()->(address)");
  // routing per remote eid
  const remotes = chainid === 1 ? { bsc: EID.bsc, base: EID.base } : { ethereum: EID.ethereum, base: EID.base };
  e.routing = {};
  for (const [name, eid] of Object.entries(remotes)) {
    const send = await g("getSendLibrary(address,uint32)->(address)", [OFT, eid]);
    const recv = await call(chainid, endpoint, "getReceiveLibrary(address,uint32)->(address,bool)", [OFT, eid]).catch(e=>["ERR",false]);
    const isDefSend = await g("isDefaultSendLibrary(address,uint32)->(bool)", [OFT, eid]);
    const defSend = await g("defaultSendLibrary(uint32)->(address)", [eid]);
    const defRecv = await g("defaultReceiveLibrary(uint32)->(address)", [eid]);
    e.routing[`${name}(${eid})`] = {
      sendLibrary: send, isDefaultSendLibrary: isDefSend,
      receiveLibrary: Array.isArray(recv) ? recv[0] : recv, receiveIsDefault: Array.isArray(recv) ? recv[1] : null,
      defaultSendLibrary: defSend, defaultReceiveLibrary: defRecv,
    };
  }
  return e;
}

async function readUln(chainid, lib, remoteEid, label) {
  const out = { lib, remoteEid, label };
  // getUlnConfig(oapp, remoteEid) returns UlnConfig
  const ulnSig = "getUlnConfig(address,uint32)->(tuple(uint64,uint8,uint8,uint8,address[],address[]))";
  try {
    const r = await call(chainid, lib, ulnSig, [OFT, remoteEid]);
    out.uln = {
      confirmations: r[0].toString(), requiredDVNCount: r[1].toString(),
      optionalDVNCount: r[2].toString(), optionalDVNThreshold: r[3].toString(),
      requiredDVNs: r[4], optionalDVNs: r[5],
    };
  } catch (e) { out.ulnError = e.message.slice(0, 120); }
  // executor config (only on send lib)
  try {
    const r = await call(chainid, lib, "getExecutorConfig(address,uint32)->(tuple(uint32,address))", [OFT, remoteEid]);
    out.executor = { maxMessageSize: r[0].toString(), executor: r[1] };
  } catch (e) { /* receive lib has no executor */ }
  return out;
}

(async () => {
  const result = {};
  result.ofts = {};
  result.ofts.ethereum = await readOFT(1, "ethereum");
  result.ofts.bsc = await readOFT(56, "bsc");
  const epEth = result.ofts.ethereum.endpoint;
  result.endpoints = {};
  result.endpoints.ethereum = await readEndpoint(1, epEth);
  // resolve ULN config on ETH send lib -> BSC, and receive lib <- BSC
  const rt = result.endpoints.ethereum.routing;
  result.ulnConfigs = {};
  for (const [k, v] of Object.entries(rt)) {
    const eid = parseInt(k.match(/\((\d+)\)/)[1]);
    if (v.sendLibrary && v.sendLibrary.startsWith("0x") && v.sendLibrary !== ethers.ZeroAddress)
      result.ulnConfigs[`send->${k}`] = await readUln(1, v.sendLibrary, eid, `sendLib ${k}`);
    if (v.receiveLibrary && v.receiveLibrary.startsWith("0x") && v.receiveLibrary !== ethers.ZeroAddress)
      result.ulnConfigs[`recv<-${k}`] = await readUln(1, v.receiveLibrary, eid, `recvLib ${k}`);
  }
  fs.writeFileSync("state_dump.json", JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
