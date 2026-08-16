# Tools — how this repo was produced (reproducibility)

These are the exact scripts used to resolve the graph, read live state, simulate
guards, enumerate DVN signers, and diff against upstream. They are included so an
auditor can re-run or extend the data collection. No secrets are embedded beyond the
task-provided public API keys (Etherscan V2 / Blockscout) already in the prompt.

| Script | Purpose |
|---|---|
| `fetch.py` | Etherscan V2 `getsourcecode` fetch + standard-json unpacking into a source tree; RPC helper. |
| `chain.js` | Proxy-aware (`undici`) `eth_call`/RPC transport + ethers ABI encode/decode. Base for all JS readers. |
| `read_state.js` | Reads OFT + EndpointV2 live state (owner, multisig, supply, peers, routing) on ETH & BSC. |
| `classify.js` | Classifies every downstream/upstream address (contract vs EOA, verified, proxy) + BSC routing/ULN. |
| `resolve.js` | Resolves proxy implementations (EIP-1967 / Safe masterCopy) and reads Safe owners/threshold, DVN params. |
| `identify.js` | Maps DVN/executor addresses to operators via LayerZero metadata; checks impl/singleton verification. |
| `simulate.js` | **Empirical guard map** — simulates every privileged target function from an unprivileged & authority address. |
| `dvn_logs.js` | Enumerates DVN active signers & role holders from `UpdateSigner`/`RoleGranted` logs (Etherscan logs API). |
| `integrity.js` | Diffs bundled OZ (v5.4.0) and LayerZero OApp/OFT files against upstream GitHub. |
| `events.js` | Ownership/minter history and cross-chain `OFTSent`/`OFTReceived` counts. |

**Runtime.** Node ≥ 18 (`npm i ethers@6 undici`) and Python 3. RPCs used:
`ethereum-rpc.publicnode.com`, `bsc-rpc.publicnode.com`. Data endpoints:
`api.etherscan.io/v2` (chainid-scoped). Outbound HTTPS goes through the session proxy;
`chain.js` sets an `undici` `ProxyAgent` from `HTTPS_PROXY` for that reason.

Raw outputs of these scripts are preserved under
[`../state/raw-evidence/`](../state/raw-evidence/) and
[`../integrity/integrity_diff_results.json`](../integrity/integrity_diff_results.json).
