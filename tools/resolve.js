const { call, rpc, ethers } = require("./chain.js");
const fs = require("fs");
const EIP1967_IMPL = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";

async function slot(chainid, addr, s) {
  const v = await rpc(chainid, "eth_getStorageAt", [addr, s, "latest"]);
  return "0x" + v.slice(-40);
}
async function readSafe(chainid, addr) {
  const g = async (sig, args = []) => { try { return await call(chainid, addr, sig, args); } catch (e) { return "ERR:" + e.message.slice(0, 50); } };
  const masterCopy = await slot(chainid, addr, "0x0"); // Safe stores singleton at slot 0
  let owners = await g("getOwners()->(address[])");
  let threshold = await g("getThreshold()->(uint256)");
  let nonce = await g("nonce()->(uint256)");
  let version = await g("VERSION()->(string)");
  return { address: addr, masterCopy, owners, threshold: threshold?.toString?.() ?? threshold, nonce: nonce?.toString?.() ?? nonce, version };
}
async function readDVN(chainid, addr) {
  // LZ DVN inherits MultiSig(Worker): quorum(), signer set via hashLookup; also roles
  const g = async (sig, args = []) => { try { const r = await call(chainid, addr, sig, args); return typeof r === "bigint" ? r.toString() : r; } catch (e) { return "ERR:" + e.message.slice(0, 50); } };
  const eip = await slot(chainid, addr, EIP1967_IMPL);
  return {
    address: addr,
    eip1967impl: eip,
    quorum: await g("quorum()->(uint64)"),
    // Worker roles
    ADMIN_ROLE: await g("hasRole(bytes32,address)->(bool)", ["0xa49807205ce4d355092ef5a8a18f56e8913cf4a201fbe287825b095693c21775", addr]),
    DEFAULT_ADMIN_ROLE_ownerSelf: await g("hasRole(bytes32,address)->(bool)", ["0x0000000000000000000000000000000000000000000000000000000000000000", addr]),
    // messageLib allowlist size, priceFeed
    priceFeed: await g("priceFeed()->(address)"),
    worker_defaultMultiplierBps: await g("defaultMultiplierBps()->(uint16)"),
  };
}
async function readExecutor(chainid, addr) {
  const eip = await slot(chainid, addr, EIP1967_IMPL);
  const g = async (sig, args = []) => { try { const r = await call(chainid, addr, sig, args); return typeof r === "bigint" ? r.toString() : r; } catch (e) { return "ERR:" + e.message.slice(0, 50); } };
  return { address: addr, eip1967impl: eip, owner: await g("owner()->(address)") };
}

(async () => {
  const out = {};
  out.eth_owner_safe = await readSafe(1, "0x1B24eea1585375ab78efA5baAF4111B83bdCae2c");
  out.bsc_owner_safe = await readSafe(56, "0xd18d0d81b640ec77dAda51eA2178659e835caaa5");
  out.bsc_multisig_safe = await readSafe(56, "0xFA990268D84EC8C4ee792B15E607C872168482Fb");
  out.eth_executor = await readExecutor(1, "0x173272739Bd7Aa6e4e214714048a9fE699453059");
  out.bsc_executor = await readExecutor(56, "0x3ebD570ed38B1b3b4BC886999fcF507e9D584859");
  out.eth_dvn1 = await readDVN(1, "0x589dEDbD617e0CBcB916A9223F4d1300c294236b");
  out.eth_dvn2 = await readDVN(1, "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc");
  out.bsc_dvn_common = await readDVN(56, "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc");
  out.bsc_dvn_lzlabs = await readDVN(56, "0xfD6865c841c2d64565562fCc7e05e619A30615f0");
  fs.writeFileSync("resolve_dump.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch(e => { console.error("FATAL", e); process.exit(1); });
