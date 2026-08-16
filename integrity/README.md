# Integrity Check — Shared Building Blocks vs. Real Upstream

A diff-based audit is blind to a backdoor hidden in a "library" file that was quietly
altered from its known-good original. This check diffs every shared building block
bundled in the **target's verified source** against the **real upstream** repositories
(fetched fresh from GitHub, not from anything shipped with the project), at the pinned
versions.

Raw per-file results (with SHA-256 of normalized content): [`integrity_diff_results.json`](integrity_diff_results.json).
Method: fetch upstream raw file, normalize line-endings/trailing-whitespace, compare
to the bundled file. Reproduce with [`../tools/integrity.js`](../tools/integrity.js).

## Result: CLEAN — no tampering found

### OpenZeppelin Contracts — pinned `v5.4.0` (per each file's header banner)

All **11** bundled OZ files are **byte-identical** to upstream `v5.4.0`:

`access/Ownable.sol`, `token/ERC20/ERC20.sol`, `token/ERC20/IERC20.sol`,
`token/ERC20/extensions/IERC20Metadata.sol`, `token/ERC20/utils/SafeERC20.sol`,
`utils/Context.sol`, `utils/introspection/IERC165.sol`, `interfaces/IERC20.sol`,
`interfaces/IERC165.sol`, `interfaces/IERC1363.sol`, `interfaces/draft-IERC6093.sol`
— **IDENTICAL** (11/11).

### LayerZero OApp / OFT glue — upstream `LayerZero-Labs/devtools`

All **9** app-facing OApp/OFT files (the ones that define the mint/burn value path
and the messaging entrypoints) are **byte-identical** to upstream:

`oapp/OApp.sol`, `oapp/OAppCore.sol`, `oapp/OAppSender.sol`, `oapp/OAppReceiver.sol`,
`oapp/libs/OAppOptionsType3.sol`, `oft-evm/OFT.sol`, `oft-evm/OFTCore.sol`,
`oft-evm/libs/OFTMsgCodec.sol`, `oft-evm/libs/OFTComposeMsgCodec.sol`
— **IDENTICAL** (9/9).

## What this means

- The **only custom code** in the target is `src/PieverseOFT.sol` (207 lines). Every
  other file in the target's tree is stock OZ or stock LayerZero, unmodified.
- A reviewer can therefore focus scrutiny on `PieverseOFT.sol` and on the *live
  configuration/authority* (which source cannot show), and **trust the inherited
  ERC20 / OApp / OFT machinery to behave as the canonical libraries do** — that
  assumption is verified here, not assumed.
- The downstream LayerZero infrastructure contracts (EndpointV2, Send/ReceiveUln302,
  Executor, DVNs) are LayerZero's own canonical, verified deployments (saved in the
  tree); they were **identity-confirmed** against LayerZero's published metadata and
  their live parameters read on-chain, rather than diffed line-by-line against a
  monorepo (they are large, and their trust is characterized behaviorally in
  [`../offchain/LAYERZERO-OFFCHAIN-TRUST.md`](../offchain/LAYERZERO-OFFCHAIN-TRUST.md)).
