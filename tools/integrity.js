const fs = require("fs");
const cp = require("child_process");
const crypto = require("crypto");
const TGT = "/home/user/virtuals/contracts/target/PieverseOFT";

function norm(s) { return s.replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, "").replace(/\n+$/,"\n"); }
function sha(s) { return crypto.createHash("sha256").update(norm(s)).digest("hex").slice(0, 16); }

async function fetchRaw(url) {
  try { const r = await fetch(url); if (!r.ok) return { err: r.status }; return { text: await r.text() }; }
  catch (e) { return { err: e.message }; }
}
function unified(a, b, path) {
  fs.writeFileSync("/tmp/_a", a); fs.writeFileSync("/tmp/_b", b);
  try { cp.execSync("diff -u /tmp/_a /tmp/_b", { encoding: "utf8" }); return ""; }
  catch (e) { return e.stdout || "(diff error)"; }
}

// OZ files: local path (under lib/openzeppelin-contracts/) -> upstream path (under contracts/)
const OZ = [
  "access/Ownable.sol", "token/ERC20/ERC20.sol", "token/ERC20/IERC20.sol",
  "token/ERC20/extensions/IERC20Metadata.sol", "token/ERC20/utils/SafeERC20.sol",
  "utils/Context.sol", "utils/introspection/IERC165.sol",
  "interfaces/IERC20.sol", "interfaces/IERC165.sol", "interfaces/IERC1363.sol", "interfaces/draft-IERC6093.sol",
];
const OZ_TAG = "v5.4.0";

// LZ files: local (under lib/devtools/) -> {repo, ref, path}
const LZ_DEV = [
  "packages/oapp-evm/contracts/oapp/OApp.sol",
  "packages/oapp-evm/contracts/oapp/OAppCore.sol",
  "packages/oapp-evm/contracts/oapp/OAppSender.sol",
  "packages/oapp-evm/contracts/oapp/OAppReceiver.sol",
  "packages/oapp-evm/contracts/oapp/libs/OAppOptionsType3.sol",
  "packages/oft-evm/contracts/OFT.sol",
  "packages/oft-evm/contracts/OFTCore.sol",
  "packages/oft-evm/contracts/libs/OFTMsgCodec.sol",
  "packages/oft-evm/contracts/libs/OFTComposeMsgCodec.sol",
];

(async () => {
  const report = { openzeppelin: { tag: OZ_TAG, files: {} }, layerzero_devtools: { ref: "main", files: {} } };
  for (const p of OZ) {
    const local = fs.readFileSync(`${TGT}/lib/openzeppelin-contracts/contracts/${p}`, "utf8");
    const up = await fetchRaw(`https://raw.githubusercontent.com/OpenZeppelin/openzeppelin-contracts/${OZ_TAG}/contracts/${p}`);
    if (up.err) { report.openzeppelin.files[p] = { status: "UPSTREAM_FETCH_ERR", err: up.err }; continue; }
    const same = norm(local) === norm(up.text);
    report.openzeppelin.files[p] = { status: same ? "IDENTICAL" : "DIFFERS", localSha: sha(local), upstreamSha: sha(up.text) };
    if (!same) report.openzeppelin.files[p].diff = unified(norm(local), norm(up.text)).split("\n").slice(0, 40).join("\n");
    console.log(`OZ ${same ? "OK  " : "DIFF"} ${p}`);
  }
  for (const p of LZ_DEV) {
    const local = fs.readFileSync(`${TGT}/lib/devtools/${p}`, "utf8");
    const up = await fetchRaw(`https://raw.githubusercontent.com/LayerZero-Labs/devtools/main/${p}`);
    if (up.err) { report.layerzero_devtools.files[p] = { status: "UPSTREAM_FETCH_ERR", err: up.err }; console.log(`LZ ERR ${p} ${up.err}`); continue; }
    const same = norm(local) === norm(up.text);
    report.layerzero_devtools.files[p] = { status: same ? "IDENTICAL" : "DIFFERS", localSha: sha(local), upstreamSha: sha(up.text) };
    if (!same) report.layerzero_devtools.files[p].diff = unified(norm(local), norm(up.text)).split("\n").slice(0, 60).join("\n");
    console.log(`LZ ${same ? "OK  " : "DIFF"} ${p}`);
  }
  fs.writeFileSync("integrity_dump.json", JSON.stringify(report, null, 2));
  console.log("\nwrote integrity_dump.json");
})().catch(e => { console.error("FATAL", e); process.exit(1); });
