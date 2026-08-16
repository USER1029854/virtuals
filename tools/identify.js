const { call, rpc, ethers } = require("./chain.js");
const fs = require("fs");
const KEY = "R6PYYNEX4CNFAXX4YX3K8W4NXSBGGG4QGJ";
const meta = JSON.parse(fs.readFileSync("lz_metadata.json"));

// LZ metadata is keyed by deployment key; find entries for ethereum & bsc mainnet
function findChain(eid) {
  const hits = [];
  for (const [k, v] of Object.entries(meta)) {
    const deps = v.deployments || [];
    for (const d of deps) if (String(d.eid) === String(eid)) hits.push({ key: k, dep: d, dvns: v.dvns, chainDetails: v.chainDetails });
  }
  return hits;
}
function nameDVNs(eid, addrs) {
  const chains = findChain(eid);
  const map = {};
  for (const c of chains) {
    if (!c.dvns) continue;
    for (const a of addrs) {
      const lc = a.toLowerCase();
      if (c.dvns[lc]) map[a] = { name: c.dvns[lc].canonicalName || c.dvns[lc].id, lzReadCompatible: c.dvns[lc].lzReadCompatible, deprecated: c.dvns[lc].deprecated };
    }
  }
  return map;
}

async function esGet(chainid, params) {
  const u = new URL("https://api.etherscan.io/v2/api");
  u.searchParams.set("chainid", chainid);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("apikey", KEY);
  return (await fetch(u.toString())).json();
}
async function verifiedName(chainid, addr) {
  const j = await esGet(chainid, { module: "contract", action: "getsourcecode", address: addr });
  const r = (j.result && j.result[0]) || {};
  return { name: r.ContractName || null, verified: !!(r.SourceCode && r.SourceCode.length), proxy: r.Proxy, impl: r.Implementation || null };
}
async function dvnDetail(chainid, addr) {
  const g = async (sig, args = []) => { try { const r = await call(chainid, addr, sig, args); return typeof r === "bigint" ? r.toString() : r; } catch (e) { return "ERR"; } };
  return { quorum: await g("quorum()->(uint64)"), signerCount: await g("signerCount()->(uint64)"), vid: await g("vid()->(uint32)") };
}

(async () => {
  const out = {};
  out.ethEndpointMeta = (findChain(30101)[0] || {}).dep || null;
  // name executor/uln from metadata dep
  const ethDep = (findChain(30101).find(x => x.dep.version === 2) || findChain(30101)[0] || {}).dep;
  const bscDep = (findChain(30102).find(x => x.dep.version === 2) || findChain(30102)[0] || {}).dep;
  out.ethDeployment = ethDep;
  out.bscDeployment = bscDep;
  out.ethDVNs = nameDVNs(30101, ["0x589dEDbD617e0CBcB916A9223F4d1300c294236b", "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc"]);
  out.bscDVNs = nameDVNs(30102, ["0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc", "0xfD6865c841c2d64565562fCc7e05e619A30615f0"]);

  // executor impl verification
  out.ethExecutorImpl = await verifiedName(1, "0xfe9ab78ed4f9f3dbb168d9f5e5213d78605c9805");
  out.bscExecutorImpl = await verifiedName(56, "0x43c672dc0dd3c9f7a841a2712ec8d4a9c22ddda2");
  // Safe singletons verification
  out.ethSafeSingleton = await verifiedName(1, "0x41675C099F32341bf84BFc5382aF534df5C7461a");
  out.bscSafeSingleton = await verifiedName(56, "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762");
  // DVN signer details
  out.dvnDetails = {
    eth_dvn1: await dvnDetail(1, "0x589dEDbD617e0CBcB916A9223F4d1300c294236b"),
    eth_dvn2: await dvnDetail(1, "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc"),
    bsc_dvn_common: await dvnDetail(56, "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc"),
    bsc_dvn_lzlabs: await dvnDetail(56, "0xfD6865c841c2d64565562fCc7e05e619A30615f0"),
  };
  fs.writeFileSync("identify_dump.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
})().catch(e => { console.error("FATAL", e); process.exit(1); });
