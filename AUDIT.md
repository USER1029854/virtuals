# Security Audit — Pieverse Token (PIEVERSE), LayerZero V2 OFT

**Scope.** The deployed target `0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9`
(`PieverseOFT`) on Ethereum mainnet and BSC, audited **as configured** at
2026-08-16 (live values re-read at audit time). The only bespoke code is
[`src/PieverseOFT.sol`](contracts/target/PieverseOFT/src/PieverseOFT.sol) (207 lines);
everything else in the target's tree is OpenZeppelin v5.4.0 and LayerZero OApp/OFT
code that was verified **byte-identical to upstream** (see [`integrity/`](integrity/)),
so it is treated as trusted library code and the hunt for *introduced* bugs is focused
on `PieverseOFT.sol` and how its two overrides (`constructor`, `_update`) compose with
the inherited OFT mint/burn machinery. The LayerZero endpoint / message-libraries /
DVNs / Executor and the Gnosis Safes are separate canonical deployments (their code is
in the tree for reference); the on-chain trust the target places in them is analyzed,
and the off-chain part is called out as a boundary.

**Threat model.** Hostile, unprivileged, well-resourced adversary: flash loans, many
addresses, atomic multi-step and cross-transaction sequences, extreme inputs, unlimited
patience. Excluded by instruction: pure ordering/front-running/sandwich attacks,
attacks needing other users to act mid-exploit, and a privileged party misusing its own
legitimate powers (but a code flaw whose final cash-out is an ordinary swap/redeem stays
in scope).

---

## Verdict

**No finding meets the reporting bar** (neither *economic disproportionate gain* nor
*unauthorized access to funds/control*). Both required passes were completed: the full
externally-reachable surface (§Artifact 1) and the state-dependency/composition map
including repetition and boundary cases (§Artifact 2).

This is a deliberately narrow "no findings," and it is bounded by two things that are
**not** clean bills of health, stated up front so the empty result doesn't overclaim:

1. **The bridge's safety rests off-chain.** A destination mint is authorized on-chain
   only by "endpoint called me + message came from my peer." Whether a message
   corresponds to a *real burn on the source chain* is decided by the required DVN set
   (LayerZero Labs + Google), off-chain. The on-chain half is sound; the off-chain half
   is unverifiable from the chain. See §Off-chain boundary.
2. **One genuine code defect exists** — the `supplyAllChains` accounting is asymmetric
   and can be driven to underflow — but its consequences are a **griefing DoS** and a
   **non-functional global supply cap**, neither of which is an attacker *profit* or an
   *unauthorized-access* path. It is documented in full (§Non-qualifying issues) rather
   than dressed up as a finding.

---

## System model (what backs value, where it enters/leaves, who may do what)

- **Unit of value.** PIEVERSE is a plain ERC20 that is *also* its own LayerZero OApp.
  There is no pool, oracle, AMM, lending market, reward accumulator, fee, or price feed
  in the target — so there is no in-protocol quantity an unprivileged actor can
  *manipulate* to mis-price or over-withdraw. Value = the token balances themselves.
- **Where value enters/leaves a chain.** Only three mint paths and one burn path:
  - Mint: (a) `constructor` one-time (900M ETH / 100M BSC); (b) `mint()` — gated by
    `isMinter`; (c) `_credit` on cross-chain receive — reachable only through the
    endpoint from the configured peer.
  - Burn: `_debit` on cross-chain send (`send()` burns the caller's own tokens). There
    is **no public `burn`**.
- **Who may do what (live).** owner = Gnosis Safe 2-of-3 `0x1B24…` (also LZ `delegate`);
  `multisig` var = EOA `0x7a37…` on ETH / Safe 4-of-6 on BSC; **no active minters**;
  transfer restriction **permanently lifted** (`transferAllowedTime` in the past and
  un-re-settable, see §Artifact 2 boundary case). Full detail:
  [`state/AUTHORITY-AND-CONFIG-STATE.md`](state/AUTHORITY-AND-CONFIG-STATE.md).

**Properties that must hold for honest users not to be robbed, and their status:**

| # | Property | Status |
|---|---|---|
| P1 | Only the endpoint, relaying a peer-authenticated message, can mint via the cross-chain path | **Holds on-chain** (`OnlyEndpoint` + `OnlyPeer`, verified by simulation). Rests off-chain on DVN honesty. |
| P2 | No unprivileged caller can mint, or grant itself minter/owner/multisig | **Holds** (all mint/role paths guarded; no self-grant path exists) |
| P3 | A cross-chain transfer conserves token value (burn X on src ⇒ mint ≤X on dst) | **Holds** (standard OFT; `_credit`/`_debit` unmodified; dust rounds *down*) |
| P4 | `send()` cannot move tokens the caller doesn't own | **Holds** (`_debit(msg.sender,…)` burns caller only) |
| P5 | Global supply ≤ `MAX_SUPPLY` | **Does NOT hold** — but only breachable by a *privileged* minter (out of scope); see §Non-qualifying |
| P6 | Outbound bridging is always available to honest users | **Can be denied** by the `supplyAllChains` underflow griefing (no attacker profit); see §Non-qualifying |

---

## Off-chain boundary (the real risk surface, stated plainly)

The target delegates *all* cross-chain message authenticity to LayerZero. On-chain, the
only checks before a mint are `msg.sender == endpoint` and `origin.sender == peers[srcEid]`
(both verified present and effective). Every field `_lzReceive` trusts — `srcEid`,
`sendTo`, `amountSD`, `nonce` — arrives inside the endpoint-delivered, DVN-verified
packet, so each is bound to what the DVNs attested (no field is merely supplied
alongside an authenticated blob). Replay/double-execution is handled by the endpoint's
nonce+payloadHash machinery in the canonical `EndpointV2`/`ReceiveUln302` (in the tree).

**What is not verifiable on-chain:** that a message the DVNs signed corresponds to a
real burn on the source chain. If **both** required DVNs (LayerZero Labs `0x589dEDbD…`
and Google `0xD56e4eAb…`, each a 2-of-3 signer multisig, **0 optional** DVNs) sign a
message for a burn that never happened, `_credit` mints unbacked PIEVERSE and no
on-chain check stops it. Equally, the owner Safe — as LZ `delegate` — can *change* that
DVN set/quorum/libraries and then forge mints. So the token's supply integrity depends
on (a) the honesty/security of two off-chain DVN operators and (b) the owner Safe not
reconfiguring the security stack. On-chain evidence bounds the past only: all 737
historical ETH mints came from the one configured peer (BSC) and the cross-chain
mint/burn ledger balances exactly to the token (see
[`offchain/LAYERZERO-OFFCHAIN-TRUST.md`](offchain/LAYERZERO-OFFCHAIN-TRUST.md)). This
says nothing about what a future compromised 2-of-2, or a malicious delegate, could do.

---

## Non-qualifying issues (real, but below the economic / unauthorized-access bar)

### N1 — `supplyAllChains` is asymmetric and can be driven to underflow (griefing DoS; broken global cap)

**Code.** `_update` decrements the counter on *every* burn but `_credit` never
increments it on a cross-chain mint:

```solidity
// PieverseOFT._update (runs on every mint/burn/transfer)
super._update(from, to, value);
if (to == address(0)) {
    supplyAllChains -= value;      // decrements on burn; CHECKED (0.8.25) → reverts on underflow
}
// mint()/constructor do `supplyAllChains += amount`, but OFT._credit (cross-chain mint) does NOT.
```

So a cross-chain **receive** mints tokens without raising `supplyAllChains`, while a
cross-chain **send** lowers it. Because the tokens are *recycled* (burned on send,
re-minted on receive), an attacker can decrement the counter without consuming capital:

**Trace (griefing, no profit).** `supplyAllChains_eth = 999,434,906.79`. Attacker holds
`C` PIEVERSE (recoverable).
- Round trip: `send C` ETH→BSC (`supplyAllChains_eth -= C`) then `send C` BSC→ETH
  (`supplyAllChains_bsc -= C`); attacker's `C` returns to ETH.
- After ⌈999.43M / C⌉ round trips (shrinking `C` on the last step), drive
  `supplyAllChains_eth` to ≈ 0. With `C = 100M`: ~10 round trips ≈ 19 LZ messages
  (~$100–300 in fees) + a temporary 100M-token capital lock.
- **Effect:** thereafter any honest `send()` from ETH of amount `> supplyAllChains_eth`
  hits `supplyAllChains -= value` underflow → **revert**. Outbound bridging from the
  chain is denied until the owner calls `syncSupplyAllChains(...)` to reset it — which
  the attacker can immediately re-drain.

**Why it is not a reportable finding.** The attacker gains nothing (spends fees to deny
service) — fails the economic bar; and it accesses no funds or control — not
unauthorized access. The underflow *reverts* (checked math), so it cannot wrap the
counter to a huge value; there is no path from here to minting or theft. It is a real
DoS/accounting defect, not a value/authz vulnerability.

**Same defect, second consequence — P5 (global cap) is not enforced.** Because
cross-chain receives don't count and `syncSupplyAllChains` can reset the counter,
`MAX_SUPPLY` bounds only a *local, resettable* figure, not global supply. Exploiting
this to over-mint still requires `isMinter` (privileged) — out of scope — so it is a
design flaw, not an unprivileged finding.

**Minimal fix.** Increment `supplyAllChains` in `_credit` symmetrically (or drop the
per-chain counter and enforce the cap only where it can be meaningful), and guard the
decrement against underflow with an explicit floor rather than relying on it to revert.

### N2 — ETH `multisig` is a single EOA, but its powers are currently inert
`multisig = 0x7a37…` (EOA, one key) gates `setWhitelisted` and `setTransferAllowedTime`.
A leaked key is normally an "unauthorized access" concern, but **as configured** neither
power can affect value: the whitelist is only read while the (permanently-lifted)
transfer restriction is active, and `setTransferAllowedTime` **always reverts** now
(§Artifact 2, boundary case B1). So even a compromised `multisig` key cannot move funds
or seize control today. Recorded as centralization risk, not a finding.

### N3 — Restriction logic is dead code / permanently un-restrictable
Once `transferAllowedTime` passed, the grace-period branch of `setTransferAllowedTime`
sets `ETA = transferAllowedTime + 1 days` (a past time) and then requires a *future*
`newTimestamp ≤ ETA` — impossible. The token can never be re-restricted. Benign for
users (can't be frozen); noted because it means the whitelist/timelock subsystem is
effectively removed from the live system.

---

## Artifact 1 — Complete externally-reachable entry-point enumeration

Every `public`/`external` function, plus fallback/receive, on the deployed target
(bespoke + inherited, since all are callable on the contract). Built mechanically from
source (`grep` over the inheritance chain); **no `receive`/`fallback` exists**, so
direct ETH transfers revert.

### State-mutating entry points

| # | Function (origin) | Guard | Why an arbitrary caller can't abuse it |
|---|---|---|---|
| 1 | `mint(address,uint256)` *(PieverseOFT)* | `require(isMinter[msg.sender])` + cap check | No active minters live; unprivileged call reverts `Not authorized to mint` (simulated). Mint is the token's only value-creation, fully gated. |
| 2 | `setMinter(address)` *(PieverseOFT)* | `onlyOwner` | Reverts `OwnableUnauthorizedAccount` for non-owner (simulated). Only the 2-of-3 Safe can grant minters. |
| 3 | `setWhitelisted(address)` *(PieverseOFT)* | `msg.sender == multisig` | Reverts `Only multisig…`. Also inert: whitelist only read during the (permanently-off) restriction. |
| 4 | `setTransferAllowedTime(uint256)` *(PieverseOFT)* | `msg.sender == multisig` + future-ts + grace bound | Reverts for non-multisig; **always reverts even for multisig now** (N3). Cannot freeze transfers. |
| 5 | `syncSupplyAllChains(uint256)` *(PieverseOFT)* | `onlyOwner`, `≤ MAX_SUPPLY` | Reverts `OwnableUnauthorizedAccount` for non-owner. Only affects the (privileged-only) `mint` cap counter. |
| 6 | `transfer(address,uint256)` *(ERC20)* | balance/`_update` | Moves only caller's own tokens; restriction inert; standard OZ v5. |
| 7 | `transferFrom(address,address,uint256)` *(ERC20)* | allowance + balance | Standard OZ v5; needs prior approval from `from`. No custom logic. |
| 8 | `approve(address,uint256)` *(ERC20)* | — | Sets caller's own allowance only. |
| 9 | `send(SendParam,MessagingFee,address)` payable *(OFTCore)* | burns `msg.sender` via `_debit` | Bridges only the caller's own tokens (burn src → mint dst, ≤ amount); dust rounds down; conserves value (P3/P4). |
| 10 | `lzReceive(Origin,bytes32,bytes,address,bytes)` payable *(OAppReceiver)* | `msg.sender==endpoint` **and** `origin.sender==peers[srcEid]` | Reverts `OnlyEndpoint` for anyone else (simulated). The mint path; on-chain-sound, off-chain-trusted (see boundary). |
| 11 | `setMsgInspector(address)` *(OFTCore)* | `onlyOwner` | Non-owner reverts. Currently `address(0)`. |
| 12 | `setPeer(uint32,bytes32)` *(OAppCore)* | `onlyOwner` | Non-owner reverts. Controls which remote can trigger mints — owner-only. |
| 13 | `setDelegate(address)` *(OAppCore)* | `onlyOwner` | Non-owner reverts. Delegate controls LZ security stack — owner-only. |
| 14 | `setEnforcedOptions(EnforcedOptionParam[])` *(OAppOptionsType3)* | `onlyOwner` | Non-owner reverts. Only affects gas options on sends. |
| 15 | `setPreCrime(address)` *(OAppPreCrimeSimulator)* | `onlyOwner` | Non-owner reverts. |
| 16 | `lzReceiveAndRevert(InboundPacket[])` payable *(precrime)* | always reverts (simulation) | Reverts with simulation result; no state persists. Not exploitable. |
| 17 | `lzReceiveSimulate(...)` payable *(precrime)* | `msg.sender==address(this)` (`OnlySelf`) | External callers rejected. |
| 18 | `transferOwnership(address)` *(Ownable)* | `onlyOwner` | Non-owner reverts. |
| 19 | `renounceOwnership()` *(Ownable)* | `onlyOwner` | Non-owner reverts. |

### View / pure entry points (no state change — cannot alter value or control)

`areTransfersAllowed`, `token`, `approvalRequired`, `oftVersion`, `sharedDecimals`,
`decimalConversionRate`, `msgInspector`, `isPeer`, `peers`, `endpoint`, `oAppVersion`,
`allowInitializePath`, `nextNonce`, `isComposeMsgSender`, `combineOptions`,
`enforcedOptions`, `quoteSend`, `quoteOFT`, `oApp`, `precrime`, `name`, `symbol`,
`decimals`, `totalSupply`, `balanceOf`, `allowance`, `owner`, and the public-var getters
`isWhitelisted`, `isMinter`, `MAX_SUPPLY`, `supplyAllChains`, `transferAllowedTime`,
`ETA`, `multisig`. — Each is read-only; `quoteSend`/`quoteOFT` compute over `_debitView`
(dust-down, no attacker-writable state). None returns a value another contract in scope
prices off in a way an attacker can move.

---

## Artifact 2 — State-dependency map & compositions examined

### What each mutator writes, and who reads it

| State | Written by (guard) | Read by (trusts it) | Attacker can move the writer? |
|---|---|---|---|
| `supplyAllChains` | `constructor`; `mint` (minter); `_update` burn (any sender, **↓ only**); `syncSupplyAllChains` (owner) | **`mint`** only (`_amount ≤ MAX−supplyAllChains`) | **Yes**, downward, via `send()` burns — but the sole reader `mint` is minter-gated ⇒ no unprivileged use (N1). |
| `transferAllowedTime`, `ETA` | `constructor`; `setTransferAllowedTime` (multisig) | `_update`, `areTransfersAllowed`, `setTransferAllowedTime` | No (multisig-gated) and inert now (N3). |
| `isWhitelisted` | `constructor`; `setWhitelisted` (multisig) | `_update` (restricted period only) | No; and reader path is dead (restriction off). |
| `isMinter` | `constructor`; `setMinter` (owner) | `mint`, `_update` (restricted mint) | No (owner-gated). |
| `peers[eid]` | `setPeer` (owner) | `lzReceive`, `send`/`_lzSend`, `allowInitializePath`, `isPeer` | No (owner-gated) — this is the anti-forgery anchor for mints. |
| `_balances`,`_allowances`,`_totalSupply` | ERC20 transfer/mint/burn | ERC20 views; no custom reader | Only own balances; no custom reader prices off them. |
| `msgInspector`,`enforcedOptions`,`preCrime` | owner-only setters | send-path / precrime | No (owner-gated). |

### Compositions, sequences, repetition, and boundaries actually worked

| Composition examined | Result |
|---|---|
| `send()` (writes `supplyAllChains↓`) → `mint()` (reads it) | The only attacker-influenced read in the system. Reader is **minter-gated**; unprivileged attacker cannot call it ⇒ no economic exploit. Drives N1 (griefing only). |
| **Repetition:** split one `send` into N small sends | Each `_debitView` floors to 6 decimals ⇒ *more* dust lost per split. N small ≤ 1 large. No profit. |
| **Repetition:** round-trip bridge (send out ↔ receive back) ×N | Conserves token balance (minus dust/fees each hop); its only cumulative effect is `supplyAllChains↓↓` ⇒ N1 DoS, not value creation. |
| **Boundary B1:** cross `transferAllowedTime` (restricted→open) | Already crossed and irreversible (N3). No value is extractable at/around the boundary; no attacker action gates it. |
| **Boundary B2:** cross-chain `_credit` mint vs `_update` mint-guard during restriction | During restriction, `_credit` mint requires `isMinter[endpoint]`; if unset, receives revert — a *liveness* gap (retryable LZ message), not attacker value. Inert now. |
| Reentrancy / callback interleave | No `receive`/`fallback`; only external calls are to the trusted `endpoint` (`send`, `sendCompose`) and an owner-set `msgInspector` (unset). Burn/mint state is fully settled before any external call. No half-updated-balance window an attacker controls. |
| Hostile-token / flash-loan amplification | Target touches no external token and no price/pool; PIEVERSE is the only asset. No oracle/reserve to distort ⇒ flash loans buy no advantage. |
| `transferFrom` with custom `_update` | `from` is the token owner; restriction (inert) checks `isWhitelisted[from]`; standard allowance semantics. No third-party fund movement without approval. |
| `_toSD` uint64 overflow on huge `send` | Reverts above ~1.8e13 tokens; unreachable (supply is 1e9). Can't be used for grief (can't send tokens you lack). |

---

## Assumptions & what would change the verdict

- **Off-chain DVN honesty is assumed** (unverifiable from chain). If either the DVN
  2-of-2 is compromised/colludes, or the owner Safe (as delegate) re-points the DVN
  set, unbacked mints become possible — this would be the dominant risk, and it is a
  trust assumption, not an on-chain flaw. If you *cannot* accept that assumption, the
  system is not "safe" regardless of this clean on-chain result.
- **Config is assumed as read at 2026-08-16** (no active minters; restriction lifted;
  single BSC peer; owner = 2-of-3 Safe; delegate = owner). If a minter is later added,
  or a new peer set, the guarded surfaces in Artifact 1 rows 1/12 become live owner
  powers (still privileged, still out of scope, but worth re-checking on change).
- **Library code is assumed genuine** — justified by the byte-identical integrity check
  (OZ v5.4.0 + LZ OApp/OFT). If that assumption were wrong, the whole analysis shifts;
  it was checked, not assumed.
- Conclusions that would flip if an assumption is wrong: P1 (holds only under DVN
  honesty), P5/P6 (already flagged broken/deniable via N1).
