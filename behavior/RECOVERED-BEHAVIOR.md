# Recovered & Empirically-Verified Behavior

Two kinds of artifact live here:

1. **Empirical guard maps** — state-changing functions simulated with `eth_call`
   from an *arbitrary, unprivileged* address (and, for contrast, from the real
   authority) against **current** chain state, recording the actual revert or
   success. This is behavior *observed*, not behavior *read from source*.
2. **Recovered behavior for contracts whose source is not on the target's explorer**
   — here, only the DVN off-chain-signer model needed this; the DVN *contracts*
   turned out to be verified (see note), so recovery reduced to reading their live
   authority parameters.

Every contract the target reaches is **verified source** (see the tree in
[`../README.md`](../README.md)); there is **no unverified bytecode in the value
path** that required decompilation. The genuinely unreadable trust is **off-chain**
(the DVN signer operators) and is documented in
[`../offchain/LAYERZERO-OFFCHAIN-TRUST.md`](../offchain/LAYERZERO-OFFCHAIN-TRUST.md).

---

## A. Target `PieverseOFT` — empirical guard map

Simulated on Ethereum mainnet at audit time. `UNPRIV = 0x1111…1111` (no roles).
Raw output: [`../state/raw-evidence/05_target_guard_simulation.json`](../state/raw-evidence/05_target_guard_simulation.json).

| Function | From UNPRIV | From owner Safe `0x1B24` | From `multisig` EOA `0x7a37` |
|---|---|---|---|
| `mint(to,amt)` | **REVERT** `Not authorized to mint` | **REVERT** `Not authorized to mint` | **REVERT** `Not authorized to mint` |
| `setMinter(addr)` | **REVERT** `OwnableUnauthorizedAccount` | **SUCCESS** | REVERT `OwnableUnauthorizedAccount` |
| `setWhitelisted(addr)` | **REVERT** `Only multisig can manage whitelist` | — | **SUCCESS** |
| `setTransferAllowedTime(t)` | **REVERT** `Only multisig can set transfer time` | — | REVERT `New timestamp exceeds grace period` (auth passed; business-logic bound hit) |
| `syncSupplyAllChains(n)` | **REVERT** `OwnableUnauthorizedAccount` | **SUCCESS** | — |
| `setPeer(eid,peer)` | **REVERT** `OwnableUnauthorizedAccount` | (owner-only) | — |
| `setDelegate(addr)` | **REVERT** `OwnableUnauthorizedAccount` | (owner-only) | — |
| `transferOwnership(addr)` | **REVERT** `OwnableUnauthorizedAccount` | (owner-only) | — |
| `setMsgInspector(addr)` | **REVERT** `OwnableUnauthorizedAccount` | (owner-only) | — |
| `lzReceive(origin,…)` | **REVERT** `OnlyEndpoint(0x1111…)` | — | — |
| `transfer(to,0)` | **SUCCESS** (transfers live) | — | — |
| `transfer(to,1e18)` (zero bal) | **REVERT** `ERC20InsufficientBalance` | — | — |

### What this establishes empirically

- **No unprivileged path mints, moves authority, or reconfigures anything.** Every
  privileged entrypoint reverts for an arbitrary caller with the exact guard shown.
- **The only address that can trigger a mint via the cross-chain path is the LZ
  endpoint** — `lzReceive` reverts `OnlyEndpoint` for anyone else, and even the
  endpoint's call must pass the peer check (`_getPeerOrRevert == origin.sender`).
- **`mint()` currently reverts even for the owner** because there is no active minter
  (`isMinter` all false). Minting is a *latent* owner power, reached in two steps:
  `setMinter(x)` (owner, confirmed SUCCESS) → `mint` from `x`.
- **`syncSupplyAllChains` succeeds from the owner Safe** — confirming the owner can
  reset the local supply counter and thereby restore mint headroom up to `MAX_SUPPLY`
  (see [`../state/AUTHORITY-AND-CONFIG-STATE.md`](../state/AUTHORITY-AND-CONFIG-STATE.md) §2).
- The **whitelist / transfer-time gate is inert** now (transfers live); the multisig
  gate itself is confirmed reachable (`setWhitelisted` SUCCESS from `0x7a37`).

### Capability summary (who can do what — capability, not exploitability)

| Capability | Requires |
|---|---|
| Mint up to remaining local headroom | owner Safe (2-of-3): `setMinter` → minter: `mint` |
| Reset local supply cap counter → mint up to 1B/chain | owner Safe (2-of-3): `syncSupplyAllChains` + above |
| Add a new "trusted" source chain (new mint origin) | owner Safe: `setPeer` |
| Re-point the LZ security stack (DVNs/quorum/libs) | owner Safe as **delegate** (endpoint config) |
| Freeze transfers again (future time) / manage whitelist | ETH: `0x7a37` **EOA**; BSC: 4-of-6 Safe |
| Forge an inbound mint with no source burn | **both** DVNs (LZ Labs + Google) attesting falsely |

---

## B. LayerZero Executor & DVN contracts — verification status

During resolution these initially appeared unverified due to **transient Etherscan
rate-limiting**; clean re-checks show all are verified. Recorded here so the audit
does not chase a false "unverified" flag:

| Contract | Address | Verified as | Where |
|---|---|---|---|
| Executor (ETH) | proxy `0x173272739…` / impl `0xfe9ab78…` | `OptimizedTransparentUpgradeableProxy` / `Executor` | chain 1 |
| Executor (BSC) | proxy `0x3ebD570…` / impl `0x43c672…` | same | chain 56 |
| LayerZero Labs DVN (ETH) | `0x589dEDbD…` | `DVN` | chain 1 |
| LayerZero Labs DVN (BSC) | `0xfD6865c…` | `DVN` (identical source to ETH) | chain 56 |
| Google DVN | `0xD56e4eAb…` (same addr all chains) | `VerifierNetwork` | verified on chain 1, 56, 8453, 42161, 10, 137, 43114 |

The only genuinely **unverified** contract found anywhere in the graph is the
**BSC `multisig` Safe proxy** `0xFA99…` (BscScan shows no source) — but it is a
standard Gnosis `SafeProxy` (171-byte proxy; `masterCopy` slot = `0x29fc…` SafeL2
v1.4.1, verified). Resolved by identity + storage read, not left opaque.

---

## C. DVN recovered authority parameters (read live)

The DVN *code* is verified and saved under
[`../contracts/downstream/layerzero/dvn/`](../contracts/downstream/layerzero/dvn/).
What cannot be read from code is the live **signer/admin set** — recovered from
on-chain reads, `UpdateSigner`/`RoleGranted` logs, and constructor arguments.

| DVN | quorum | signerSize | Active signers (evidence) | Admins |
|---|---|---|---|---|
| LZ Labs DVN (ETH) `0x589dEDbD…` | **2** | **3** | `0x03429038…`, `0x9b16cF45…`, `0x238fC6E3…` (from `UpdateSigner` logs) | ~24 `ADMIN_ROLE` holders (LZ ops) |
| Google `VerifierNetwork` (ETH) `0xD56e4eAb…` | **2** | **3** | `0x0D099360…`, `0x94bC8Ba1…`, `0xDdBDC840…` (from constructor args) | 3 admins: `0x5EE2B0…`, `0x5b1DaD…`, `0x21C3de…` |
| LZ Labs DVN (BSC) `0xfD6865c…` | **2** | **3** | (set in constructor / rotated; not fully enumerated — see UNRESOLVED) | LZ ops |
| Google `VerifierNetwork` (BSC) `0xD56e4eAb…` | **2** | **3** | (constructor-set) | LZ/Google ops |

- Each required DVN is itself a **2-of-3 ECDSA multisig** (`MultiSig.sol`,
  `verifySignatures`) over off-chain signer keys.
- `setSigner`/`setQuorum` are `onlySelf` (reached only through the DVN's own
  quorum-signed `execute`/`quorumChangeAdmin`); `execute` is `onlyRole(ADMIN_ROLE)`.
  Simulated `execute([])` from UNPRIV **reverts** (access control) on every DVN.
- **Note on Google DVN initial signers:** because `MultiSig`'s constructor sets
  signers *without emitting `UpdateSigner`*, the initial signer set is invisible to
  log queries; it was recovered by decoding the verified deployment's
  `ConstructorArguments` (shown above). Post-deploy signer changes (if any) would
  appear in logs.
