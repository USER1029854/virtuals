# Live Authority & Configuration State

All values read directly from Ethereum mainnet (chainid 1) and BNB Smart Chain
(chainid 56) at audit time (2026-08-16) via `eth_call` against public RPCs and
Etherscan V2. Raw reads are in [`raw-evidence/`](raw-evidence/). Nothing here is
inferred from source alone — every value was read from chain.

> The target is a LayerZero V2 **OFT** (omnichain fungible token). The contract at
> `0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9` is a **verified contract on Ethereum
> mainnet and BNB Smart Chain**, deployed at the same address on both. It has **no
> code on Base** (the chain the discovery step labeled it with — the address is an
> empty EOA there; see [`../UNRESOLVED.md`](../UNRESOLVED.md) §Chain discrepancy).

---

## 1. Token identity & fixed parameters

| Field | Value | Source |
|---|---|---|
| Name / Symbol | `Pieverse Token` / `PIEVERSE` | `name()`,`symbol()` |
| Decimals (local) | 18 | `decimals()` |
| `sharedDecimals` (OFT wire) | 6 | `sharedDecimals()` |
| `decimalConversionRate` | 1e12 (`10**(18-6)`) | `decimalConversionRate()` |
| `MAX_SUPPLY` (constant) | 1,000,000,000 × 1e18 | `MAX_SUPPLY()` |
| Deployed | 2025-10-29 01:56:47 UTC, ETH block 23,679,919 | `getcontractcreation` |
| Deployer | `0x7a37945bF6c4a3A9454c4c808080Ba6063304590` (EOA) | creation tx |
| LayerZero EndpointV2 | `0x1a44076050125825900e736c501f859c50fE728c` (both chains) | `endpoint()` |
| Endpoint EID: ETH / BSC | 30101 / 30102 | `endpoint.eid()` |

Constructor mints 90% (900M) on Ethereum, 10% (100M) on BSC. No other chain in
this OFT mesh mints at construction.

---

## 2. Supply state (read live) — **flagged for coherence**

| Metric | Ethereum | BSC |
|---|---|---|
| `totalSupply()` | 909,275,617.078099 | 90,724,382.921901 |
| `supplyAllChains()` | **999,434,906.788568** | **990,165,658.941985** |
| Real circulating (ETH+BSC totalSupply) | **1,000,000,000.000000 exactly** | ← same |
| Net bridged BSC→ETH since deploy | +9,275,617.078099 (minted on ETH, burned on BSC) | |

**Coherence flags (config-state, not exploitability):**

- The two chains' `supplyAllChains` counters **disagree** (999.43M vs 990.17M) and
  **neither equals** the true global circulating supply (exactly 1.000B). The
  counter is incremented on mint and decremented on burn *per chain independently*,
  so it drifts and is only a loose local figure. `syncSupplyAllChains(uint256)`
  (owner-only) can reset it to any value ≤ `MAX_SUPPLY`.
- Consequence for the audit: `MAX_SUPPLY` is **not a hard global cap**. `mint()`'s
  headroom check (`_amount <= MAX_SUPPLY - supplyAllChains`) is evaluated against
  the *local, owner-resettable* counter. An owner that calls `syncSupplyAllChains(0)`
  restores up to 1B of local mint headroom, on **each** chain independently.

---

## 3. Authority state (who holds power right now)

### 3a. Ethereum

| Role (var / mechanism) | Holder | Kind | Powers |
|---|---|---|---|
| `owner` (OZ Ownable) | `0x1B24eea1585375ab78efA5baAF4111B83bdCae2c` | **Gnosis Safe 2-of-3** | `setMinter`, `syncSupplyAllChains`, `setPeer`, `setDelegate`, `setMsgInspector`, `transferOwnership` |
| LZ `delegate` (on endpoint) | `0x1B24…` (same Safe) | Gnosis Safe 2-of-3 | Reconfigure the **entire LZ security stack** for this OApp: send/receive libraries, DVN set, quorum, executor, enforced options |
| `multisig` (state var) | `0x7a37945bF6c4a3A9454c4c808080Ba6063304590` | **EOA (single key!)** | `setWhitelisted`, `setTransferAllowedTime` |
| Active minters | **none** (`isMinter` = false for all checked incl. owner & deployer) | — | `mint()` currently reverts for everyone until owner re-adds a minter |

- **Ownership history:** deployer EOA `0x7a37…` → transferred to the 2-of-3 Safe
  `0x1B24…` at ETH block 23,789,421. Moving from EOA to multisig is a hardening step.
- **Minter history:** deployer `0x7a37…` was set to minter at construction, then
  **removed** (`MinterUpdated(0x7a37…, false)`) at block 23,847,050. No active minters remain.
- **The ETH `multisig` variable is an EOA, not a multisig.** Despite the name and the
  source comment ("managed by multisig"), whitelist and transfer-timing control on
  Ethereum sits behind a **single private key**. (On BSC the same variable *is* a Safe — see 3b.)

### 3b. BSC

| Role | Holder | Kind |
|---|---|---|
| `owner` / `delegate` | `0xd18d0d81b640ec77dAda51eA2178659e835caaa5` | **Gnosis Safe 2-of-3** (same 3 signers as the ETH owner Safe) |
| `multisig` (state var) | `0xFA990268D84EC8C4ee792B15E607C872168482Fb` | **Gnosis Safe 4-of-6** |
| Active minters | none checked active | — |

### 3c. Gnosis Safe internals (read live)

| Safe | Chain | Threshold | Owners | Singleton (v1.4.1) |
|---|---|---|---|---|
| `0x1B24…` (token owner) | ETH | **2 / 3** | `0x7a37…`, `0x48b87B0da8d15b28169728C9B888aE2641C2f1e9`, `0x07720CF13045b1DeF2Ab68f5CC2f8534bf433F61` | `0x4167…` `Safe` |
| `0xd18d…` (token owner) | BSC | **2 / 3** | same three as above | `0x29fc…` `SafeL2` |
| `0xFA99…` (`multisig` var) | BSC | **4 / 6** | the three above + `0x9C99003D77715A0d96419fD683546f6c2Ce6215f`, `0x677082d633D65B12f69384a28B6F793d3baE4a1C`, `0x5F1B567E94f12D16A7997d9bd548b636A07C02d1` | `0x29fc…` `SafeL2` |

`0x7a37…` (the ETH `multisig` EOA and original deployer) is **also a signer on all
three Safes** — a shared key across the token-owner Safes and the BSC multisig Safe.

---

## 4. LayerZero security-stack configuration (read live)

The security stack decides whether an inbound cross-chain message is accepted and
therefore whether tokens are **minted** on the destination. Full detail and the
off-chain implications are in [`../offchain/LAYERZERO-OFFCHAIN-TRUST.md`](../offchain/LAYERZERO-OFFCHAIN-TRUST.md).

### 4a. Ethereum ↔ BSC pathway (the only wired path — peers below)

| Config | ETH side (for BSC path) | BSC side (for ETH path) |
|---|---|---|
| Send library | `SendUln302` `0xbB2Ea70…` **(pinned, non-default)** | `SendUln302` `0x9F8C64…` **(pinned)** |
| Receive library | `ReceiveUln302` `0xc02Ab410…` **(pinned)** | `ReceiveUln302` `0xB217266…` **(pinned)** |
| Required DVNs (send) | **2** — LayerZero Labs `0x589dEDbD…` + Google `0xD56e4eAb…` | **2** — Google `0xD56e4eAb…` + LayerZero Labs `0xfD6865c…` |
| Required DVNs (receive) | same two | same two |
| Optional DVNs | 0 | 0 |
| Confirmations (send / receive) | 15 / 64 | 64 / 15 |
| Executor | `0x173272739…` → impl `0xfe9ab78…` `Executor` | `0x3ebD570…` → impl `0x43c672…` `Executor` |
| maxMessageSize | 10000 | 10000 |

- **DVN requirement is 2-of-2** (both LayerZero Labs' and Google's DVN must attest;
  no optional DVNs, so there is no N-of-M redundancy — either DVN failing to sign
  **stalls** the path; both signing falsely **forges** a mint).
- Confirmations are **coherent across the pair**: BSC→ETH requires 64 BSC-block
  confirmations (set on both BSC-send and ETH-receive); ETH→BSC requires 15
  ETH-block confirmations (set on both ETH-send and BSC-receive).
- Libraries are **pinned** (not left on the endpoint default), which protects the
  app from a future default-library migration — a security-positive configuration.

### 4b. Peers (`peers[eid]` — the trusted remote OApp per chain)

| Chain | Peer set for | Value |
|---|---|---|
| ETH | BSC (30102) | `0x…0e63b9c287e32a05e6b9ab8ee8df88a2760225a9` (the token itself) |
| ETH | Base/Arb/Op/Polygon | **unset (0x0)** |
| BSC | ETH (30101) | `0x…0e63b9c287…` |

Only the **ETH↔BSC** path is wired. All 737 historical `OFTReceived` events on ETH
came from `srcEid = 30102` (BSC), consistent with the single peer. Adding a peer for
any other chain is an `onlyOwner` action.

---

## 5. Transfer restriction / whitelist state

| Field | ETH | BSC |
|---|---|---|
| `transferAllowedTime` | 1763118000 = **2025-11-14 11:00 UTC** (past → transfers live) | same |
| `ETA` (grace-period marker) | 0 | 0 |
| `areTransfersAllowed()` | **true** | true |
| Whitelisted (restricted-period bypass) | `0x7a37…` = true; owner Safe `0x1B24…` = false | `0x7a37…` = true |

The time-lock/whitelist gate (`_update`) is **currently inert** because
`block.timestamp ≥ transferAllowedTime`. During the restricted period it (a) required
minters to mint, (b) blocked burns, (c) required the `from` address to be whitelisted.
`setTransferAllowedTime` can only move the time **forward** and is bounded by a
1-day grace window once `ETA` is set (see target source + guard simulation).

---

## 6. Cross-chain activity (on-chain evidence the bridge is live)

| Metric (Ethereum side) | Value |
|---|---|
| `OFTReceived` events (mints from remote) | **737**, all from `srcEid 30102` (BSC) |
| `OFTSent` events (burns to remote) | **138** |
| Net minted on ETH via bridge from BSC | +9,275,617.078099 PIEVERSE (= exact BSC supply loss) |

The supply differential is fully explained by cross-chain flow: BSC's `totalSupply`
fell from 100M (initial) to 90.72M and ETH's rose from 900M to 909.28M by the same
amount — the OFT mint/burn accounting is internally consistent with observed events.
