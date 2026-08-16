const { ethers } = require("./chain.js");
const fs = require("fs");
const KEY = "R6PYYNEX4CNFAXX4YX3K8W4NXSBGGG4QGJ";
const ADMIN_ROLE = ethers.id("ADMIN_ROLE");
const MESSAGE_LIB_ROLE = ethers.id("MESSAGE_LIB_ROLE");
const DEFAULT_ADMIN = "0x" + "00".repeat(32);
const T_RoleGranted = ethers.id("RoleGranted(bytes32,address,address)");
const T_RoleRevoked = ethers.id("RoleRevoked(bytes32,address,address)");
const T_UpdateSigner = ethers.id("UpdateSigner(address,bool)");
const abi = ethers.AbiCoder.defaultAbiCoder();

async function esLogs(chainid, address, topics) {
  const u = new URL("https://api.etherscan.io/v2/api");
  u.searchParams.set("chainid", chainid);
  u.searchParams.set("module", "logs"); u.searchParams.set("action", "getLogs");
  u.searchParams.set("address", address);
  u.searchParams.set("fromBlock", "0"); u.searchParams.set("toBlock", "latest");
  topics.forEach((t, i) => { if (t !== null) u.searchParams.set("topic" + i, t); });
  if (topics.length > 1 && topics[0] && topics[1]) u.searchParams.set("topic0_1_opr", "and");
  u.searchParams.set("apikey", KEY);
  const r = await (await fetch(u.toString())).json();
  if (r.status !== "1" && !Array.isArray(r.result)) return { error: r.message || r.result, result: [] };
  return { result: r.result || [] };
}

const DVNS = [
  { label: "LZLabs-DVN-eth", chain: 1, addr: "0x589dEDbD617e0CBcB916A9223F4d1300c294236b" },
  { label: "Google-VN-eth", chain: 1, addr: "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc" },
  { label: "LZLabs-DVN-bsc", chain: 56, addr: "0xfD6865c841c2d64565562fCc7e05e619A30615f0" },
  { label: "Google-VN-bsc", chain: 56, addr: "0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc" },
];

async function rolesNow(chain, addr, role) {
  const g = await esLogs(chain, addr, [T_RoleGranted, role]);
  const r = await esLogs(chain, addr, [T_RoleRevoked, role]);
  if (g.error) return { error: g.error };
  const state = {};
  const events = [...g.result.map(l => ({ ...l, granted: true })), ...r.result.map(l => ({ ...l, granted: false }))]
    .sort((a, b) => (parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16)) || (parseInt(a.logIndex || "0x0", 16) - parseInt(b.logIndex || "0x0", 16)));
  for (const e of events) { const acct = "0x" + e.topics[2].slice(26); state[ethers.getAddress(acct)] = e.granted; }
  return { holders: Object.entries(state).filter(([k, v]) => v).map(([k]) => k) };
}

async function signersNow(chain, addr) {
  const l = await esLogs(chain, addr, [T_UpdateSigner]);
  if (l.error) return { error: l.error };
  const state = {};
  const evs = l.result.sort((a, b) => (parseInt(a.blockNumber, 16) - parseInt(b.blockNumber, 16)) || (parseInt(a.logIndex || "0x0", 16) - parseInt(b.logIndex || "0x0", 16)));
  for (const e of evs) { const [signer, active] = abi.decode(["address", "bool"], e.data); state[ethers.getAddress(signer)] = active; }
  return { active: Object.entries(state).filter(([k, v]) => v).map(([k]) => k), historyCount: evs.length };
}

(async () => {
  const out = {};
  for (const d of DVNS) {
    out[d.label] = {
      address: d.addr, chain: d.chain,
      activeSigners: await signersNow(d.chain, d.addr),
      ADMIN_ROLE: await rolesNow(d.chain, d.addr, ADMIN_ROLE),
      MESSAGE_LIB_ROLE: await rolesNow(d.chain, d.addr, MESSAGE_LIB_ROLE),
      DEFAULT_ADMIN_ROLE: await rolesNow(d.chain, d.addr, DEFAULT_ADMIN),
    };
    const o = out[d.label];
    console.log(d.label, "| signers:", JSON.stringify(o.activeSigners.active || o.activeSigners.error), "| admins:", JSON.stringify(o.ADMIN_ROLE.holders || o.ADMIN_ROLE.error));
  }
  fs.writeFileSync("dvn_logs_dump.json", JSON.stringify(out, null, 2));
})().catch(e => { console.error("FATAL", e); process.exit(1); });
