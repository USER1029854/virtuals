const { rpc, ethers } = require("./chain.js");
const fs = require("fs");
const abi = ethers.AbiCoder.defaultAbiCoder();
const OFT = "0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9";
const EP = "0x1a44076050125825900e736c501f859c50fE728c";

const UNPRIV = "0x1111111111111111111111111111111111111111";
const OWNER = "0x1B24eea1585375ab78efA5baAF4111B83bdCae2c";     // eth owner Safe
const MULTISIG = "0x7a37945bF6c4a3A9454c4c808080Ba6063304590"; // eth multisig EOA

function decodeRevert(data) {
  if (!data || data === "0x") return "(empty revert / require without reason or OOG)";
  if (data.startsWith("0x08c379a0")) { try { return "Error(string): " + abi.decode(["string"], "0x" + data.slice(10))[0]; } catch { } }
  if (data.startsWith("0x4e487b71")) { try { return "Panic(uint256): 0x" + abi.decode(["uint256"], "0x" + data.slice(10))[0].toString(16); } catch { } }
  // custom error: try to name common OZ/OApp ones by selector
  const known = {
    [ethers.id("OwnableUnauthorizedAccount(address)").slice(0,10)]: "OwnableUnauthorizedAccount(address)",
    [ethers.id("OnlyEndpoint(address)").slice(0,10)]: "OnlyEndpoint(address)",
    [ethers.id("OnlyPeer(uint32,bytes32)").slice(0,10)]: "OnlyPeer(uint32,bytes32)",
    [ethers.id("NoPeer(uint32)").slice(0,10)]: "NoPeer(uint32)",
    [ethers.id("ERC20InsufficientBalance(address,uint256,uint256)").slice(0,10)]: "ERC20InsufficientBalance",
    [ethers.id("InvalidDelegate()").slice(0,10)]: "InvalidDelegate()",
    [ethers.id("LZ_ULN_InvalidPacketVersion()").slice(0,10)]: "LZ_ULN_InvalidPacketVersion()",
  };
  const sel = data.slice(0, 10);
  return known[sel] ? "CustomError " + known[sel] + " (data " + data.slice(0,42) + "...)" : "CustomError selector " + sel;
}

async function sim(chainid, from, to, sig, args, value = "0x0") {
  const name = sig.slice(0, sig.indexOf("("));
  const inTypes = sig.slice(sig.indexOf("(") + 1, sig.lastIndexOf(")"));
  const selector = ethers.id(sig.replace(/\s+/g, "")).slice(0, 10);
  const data = selector + (inTypes.trim() ? abi.encode(inTypes.split(",").map(s=>s.trim()), args).slice(2) : "");
  try {
    await rpc(chainid, "eth_call", [{ from, to, data, value }, "latest"]);
    return { call: sig, from, result: "SUCCESS (no revert)" };
  } catch (e) {
    let d = e.rpcError && e.rpcError.data;
    if (d && typeof d === "object") d = d.data || null;
    return { call: sig, from, result: "REVERT", reason: decodeRevert(typeof d === "string" ? d : "0x"), rawErr: e.rpcError && e.rpcError.message };
  }
}

(async () => {
  const R = [];
  const push = async (...a) => R.push(await sim(...a));
  // mint
  await push(1, UNPRIV, OFT, "mint(address,uint256)", [UNPRIV, "1000000000000000000"]);
  await push(1, OWNER,  OFT, "mint(address,uint256)", [OWNER, "1000000000000000000"]);
  await push(1, MULTISIG, OFT, "mint(address,uint256)", [MULTISIG, "1000000000000000000"]);
  // setMinter (onlyOwner)
  await push(1, UNPRIV, OFT, "setMinter(address)", [UNPRIV]);
  await push(1, OWNER,  OFT, "setMinter(address)", [UNPRIV]);
  await push(1, MULTISIG, OFT, "setMinter(address)", [UNPRIV]);
  // setWhitelisted (onlyMultisig)
  await push(1, UNPRIV, OFT, "setWhitelisted(address)", [UNPRIV]);
  await push(1, MULTISIG, OFT, "setWhitelisted(address)", [UNPRIV]);
  // setTransferAllowedTime (onlyMultisig) — future ts
  await push(1, UNPRIV, OFT, "setTransferAllowedTime(uint256)", ["2000000000"]);
  await push(1, MULTISIG, OFT, "setTransferAllowedTime(uint256)", ["2000000000"]);
  // syncSupplyAllChains (onlyOwner)
  await push(1, UNPRIV, OFT, "syncSupplyAllChains(uint256)", ["1000"]);
  await push(1, OWNER,  OFT, "syncSupplyAllChains(uint256)", ["1000"]);
  // setPeer / setDelegate / transferOwnership / setMsgInspector (onlyOwner)
  await push(1, UNPRIV, OFT, "setPeer(uint32,bytes32)", [30184, "0x0000000000000000000000001111111111111111111111111111111111111111"]);
  await push(1, UNPRIV, OFT, "setDelegate(address)", [UNPRIV]);
  await push(1, UNPRIV, OFT, "transferOwnership(address)", [UNPRIV]);
  await push(1, UNPRIV, OFT, "setMsgInspector(address)", [UNPRIV]);
  // lzReceive direct (should be OnlyEndpoint) — Origin(uint32,bytes32,uint64), guid, msg, executor, extra
  {
    const originTuple = "tuple(uint32,bytes32,uint64)";
    const sig = "lzReceive((uint32,bytes32,uint64),bytes32,bytes,address,bytes)";
    const selector = ethers.id("lzReceive((uint32,bytes32,uint64),bytes32,bytes,address,bytes)").slice(0,10);
    const enc = abi.encode([originTuple,"bytes32","bytes","address","bytes"],
      [[30102,"0x0000000000000000000000000e63b9c287e32a05e6b9ab8ee8df88a2760225a9",1],"0x"+"00".repeat(32),"0x", UNPRIV, "0x"]);
    const data = selector + enc.slice(2);
    try { await rpc(1,"eth_call",[{from:UNPRIV,to:OFT,data},"latest"]); R.push({call:sig,from:UNPRIV,result:"SUCCESS"}); }
    catch(e){ let d=e.rpcError&&e.rpcError.data; if(d&&typeof d==="object")d=d.data||null; R.push({call:sig,from:UNPRIV,result:"REVERT",reason:decodeRevert(typeof d==="string"?d:"0x"),rawErr:e.rpcError&&e.rpcError.message}); }
  }
  // A benign transfer of 0 (transfers currently allowed) from unpriv
  await push(1, UNPRIV, OFT, "transfer(address,uint256)", [OWNER, "0"]);
  // transfer 1 token from unpriv with zero balance
  await push(1, UNPRIV, OFT, "transfer(address,uint256)", [OWNER, "1000000000000000000"]);

  fs.writeFileSync("simulate_dump.json", JSON.stringify(R, null, 2));
  for (const r of R) console.log(`${r.result.padEnd(20)} from=${r.from.slice(0,10)} ${r.call}${r.reason ? "  => " + r.reason : ""}`);
})().catch(e => { console.error("FATAL", e); process.exit(1); });
