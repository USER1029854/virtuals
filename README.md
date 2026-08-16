# Audit Repository — Pieverse Token (PIEVERSE), a LayerZero V2 OFT

**Target:** `0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9`
**What it is:** `PieverseOFT` — "Pieverse Token" / `PIEVERSE`, a LayerZero **V2
Omnichain Fungible Token** (cross-chain mint/burn token).
**Where it actually lives:** verified & deployed at that address on **Ethereum
mainnet (chainid 1)** and **BNB Smart Chain (chainid 56)**.
**Assembled:** 2026-08-16. All on-chain reads are as of that date.

> ### ⚠️ Chain discrepancy (read first)
> The discovery step labeled this target **"Base."** It is **not on Base.** At this
> address, Base holds an **empty EOA** (no code). The address resolves to a verified
> `PieverseOFT` on **Ethereum** and **BSC**. This repo is built around the Ethereum
> deployment (the 90%-supply chain) with BSC as its cross-chain peer. See
> [`UNRESOLVED.md`](UNRESOLVED.md) §1. It is also **unrelated to the "AgentToken"
> tax-rate bug** in the discovery note — PieverseOFT has no tax logic; it is a
> LayerZero OFT. Treat the discovery annotations as superseded by the on-chain facts here.

This repository is **audit-ready and self-contained**: the full source of the target
and of every contract it reaches (downstream *and* upstream), proxies resolved to
implementations, plus the live authority/config state, empirical behavior, integrity
diffs, off-chain trust analysis, and an explicit unresolved list. **325 Solidity
files** across the graph; the only bespoke code is one file (`src/PieverseOFT.sol`).

---

## How to read this repo

| You want… | Go to |
|---|---|
| The trust-graph map (this file) | below |
| The **live authority & configuration** (owners, DVNs, supply, peers, params) | [`state/AUTHORITY-AND-CONFIG-STATE.md`](state/AUTHORITY-AND-CONFIG-STATE.md) |
| **Empirical guard map** (what an unprivileged caller can/can't do, simulated) | [`behavior/RECOVERED-BEHAVIOR.md`](behavior/RECOVERED-BEHAVIOR.md) |
| The **off-chain trust** (DVNs, executor — the bridge's real risk) | [`offchain/LAYERZERO-OFFCHAIN-TRUST.md`](offchain/LAYERZERO-OFFCHAIN-TRUST.md) |
| **Integrity** check vs upstream OZ / LayerZero | [`integrity/README.md`](integrity/README.md) |
| What remains **unresolved** | [`UNRESOLVED.md`](UNRESOLVED.md) |
| Raw on-chain evidence (JSON) | [`state/raw-evidence/`](state/raw-evidence/) |
| The scripts that produced all of it | [`tools/`](tools/) |

---

## The trust graph

The target is a token that is **also** its own bridge endpoint. Value moves by
**burning** on the source chain and **minting** on the destination, gated by the
LayerZero security stack. The graph below is what bears on that.

```
                          UPSTREAM (authority over the target)
   ┌───────────────────────────────────────────────────────────────────────┐
   │  ETH owner Safe 2/3  0x1B24…  ── is also LZ `delegate` ─┐                │
   │     signers: 0x7a37, 0x48b8, 0x0772                     │ can rewrite    │
   │  ETH `multisig` EOA  0x7a37…  (single key!)             │ the DVN/lib    │
   │  BSC owner Safe 2/3  0xd18d…  (same 3 signers)          │ config below   │
   │  BSC `multisig` Safe 4/6  0xFA99…                       │                │
   │  DVN admins: LZ Labs ~24 · Google 3                     │                │
   └───────────────────────────────────────────────────────┼────────────────┘
                                                            │
                         ┌──────────────────────────────────▼─────────────────┐
   TARGET  ───────────►  │  PieverseOFT  0x0e63…  (ETH & BSC, verified)         │
   (mint on receive,     │  custom: mint/minters, multisig whitelist+timelock,  │
    burn on send)        │  supplyAllChains cap tracking                        │
                         └───┬───────────────────────────────────────┬─────────┘
                             │ leans on (downstream)                  │ peer
                             ▼                                        ▼
   ┌─────────────────────────────────────────────┐        PieverseOFT on the
   │ LayerZero EndpointV2  0x1a44… (both chains)   │        other chain (BSC⇄ETH),
   │  ├─ SendUln302   0xbB2Ea70 (ETH) / 0x9F8C (BSC)│        same address 0x0e63…
   │  ├─ ReceiveUln302 0xc02Ab4 (ETH) / 0xB217 (BSC)│
   │  ├─ Executor (proxy→impl `Executor`)          │        OFF-CHAIN (no bytecode)
   │  ├─ BlockedMessageLib 0x1ccBf0               │        ┌───────────────────────┐
   │  └─ Required DVN set (2-of-2, 0 optional): ───┼──────► │ LZ Labs DVN signers   │
   │       • LayerZero Labs DVN                    │        │ (2-of-3 off-chain)    │
   │       • Google `VerifierNetwork` DVN          │        │ Google DVN signers    │
   └─────────────────────────────────────────────┘        │ (2-of-3 off-chain)    │
                                                            │ Executor operator     │
   Gnosis Safe singletons (upstream code):                 └───────────────────────┘
     Safe v1.4.1 0x4167…  ·  SafeL2 v1.4.1 0x29fc…
```

### The value path in one paragraph

`send()` **burns** PIEVERSE on the source and asks the endpoint to emit a packet.
On the destination, only the **endpoint** may call `lzReceive` (verified:
`OnlyEndpoint`), and only for a message whose `origin.sender` equals the configured
**peer** (verified: `OnlyPeer`). Delivery requires the **ReceiveUln302** to have
recorded verification by **both** required DVNs (LayerZero Labs **and** Google), after
which `_credit` **mints** PIEVERSE to the recipient. So a destination mint is
authorized by: endpoint + peer (on-chain, trustless) **and** the 2-of-2 DVN set
(off-chain, trusted) — **or** by anyone who controls the owner Safe, which as
`delegate` can change that DVN set.

---

## Contract inventory (every node in the graph → where its code is)

### Target (bespoke code — the audit focus)
| Contract | Address (ETH & BSC) | Verified | Location |
|---|---|---|---|
| `PieverseOFT` | `0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9` | ✅ | [`contracts/target/PieverseOFT/`](contracts/target/PieverseOFT/) — bespoke logic in [`src/PieverseOFT.sol`](contracts/target/PieverseOFT/src/PieverseOFT.sol) |

### Downstream — what the target leans on (all verified LayerZero canonical)
| Contract | Address | Location |
|---|---|---|
| `EndpointV2` | `0x1a44076050125825900e736c501f859c50fE728c` (both chains) | [`contracts/downstream/layerzero/EndpointV2/`](contracts/downstream/layerzero/EndpointV2/) |
| `SendUln302` (ETH) | `0xbB2Ea70C9E858123480642Cf96acbcCE1372dCe1` | [`…/SendUln302/`](contracts/downstream/layerzero/SendUln302/) |
| `SendUln302` (BSC) | `0x9F8C645f2D0b2159767Bd6E0839DE4BE49e823DE` | [`…/bsc/SendUln302/`](contracts/downstream/layerzero/bsc/SendUln302/) (identical source) |
| `ReceiveUln302` (ETH) | `0xc02Ab410f0734EFa3F14628780e6e695156024C2` | [`…/ReceiveUln302/`](contracts/downstream/layerzero/ReceiveUln302/) |
| `ReceiveUln302` (BSC) | `0xB217266c3A98C8B2709Ee26836C98cf12f6cCEC1` | identical to ETH (see `_bsc_stack_comparison.json`) |
| `Executor` (ETH) | proxy `0x173272739Bd7Aa6e4e214714048a9fE699453059` → impl `0xfe9ab78ed4f9f3dbb168d9f5e5213d78605c9805` | [`…/Executor/`](contracts/downstream/layerzero/Executor/) |
| `Executor` (BSC) | proxy `0x3ebD570ed38B1b3b4BC886999fcF507e9D584859` → impl `0x43c672dc0dd3c9f7a841a2712ec8d4a9c22ddda2` | identical impl source |
| `BlockedMessageLib` | `0x1ccBf0db9C192d969de57E25B3fF09A25bb1D862` | [`…/BlockedMessageLib/`](contracts/downstream/layerzero/BlockedMessageLib/) |
| LZ Labs `DVN` (ETH) | `0x589dEDbD617e0CBcB916A9223F4d1300c294236b` | [`…/dvn/LayerZeroLabs-DVN-ethereum/`](contracts/downstream/layerzero/dvn/LayerZeroLabs-DVN-ethereum/) |
| LZ Labs `DVN` (BSC) | `0xfD6865c841c2d64565562fCc7e05e619A30615f0` | [`…/dvn/LayerZeroLabs-DVN-bsc/`](contracts/downstream/layerzero/dvn/LayerZeroLabs-DVN-bsc/) |
| Google `VerifierNetwork` DVN | `0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc` (both) | [`…/dvn/Google-VerifierNetwork/`](contracts/downstream/layerzero/dvn/Google-VerifierNetwork/) |

### Upstream — what holds power over the target
| Authority | Address | Kind | Location / note |
|---|---|---|---|
| Token owner + LZ delegate (ETH) | `0x1B24eea1585375ab78efA5baAF4111B83bdCae2c` | Gnosis Safe **2-of-3** | proxy [`contracts/upstream/safe/SafeProxy/`](contracts/upstream/safe/SafeProxy/) → singleton [`Safe-v1.4.1-singleton/`](contracts/upstream/safe/Safe-v1.4.1-singleton/) |
| Token owner + LZ delegate (BSC) | `0xd18d0d81b640ec77dAda51eA2178659e835caaa5` | Gnosis Safe **2-of-3** | singleton [`SafeL2-v1.4.1-singleton/`](contracts/upstream/safe/SafeL2-v1.4.1-singleton/) |
| `multisig` var (ETH) | `0x7a37945bF6c4a3A9454c4c808080Ba6063304590` | **EOA (single key)** | no code — see UNRESOLVED §2 |
| `multisig` var (BSC) | `0xFA990268D84EC8C4ee792B15E607C872168482Fb` | Gnosis Safe **4-of-6** | standard SafeProxy (unverified on BscScan; resolved by masterCopy) |
| DVN admins / signers | see [`behavior/RECOVERED-BEHAVIOR.md`](behavior/RECOVERED-BEHAVIOR.md) §C | off-chain operator keys | LayerZero Labs & Google |

---

## Headline findings for the auditor (capabilities & facts, not exploitability verdicts)

1. **This is a bridge; its supply integrity is an off-chain question.** A destination
   mint requires the **2-of-2 DVN set (LayerZero Labs + Google)** to attest — no
   optional/backup DVNs. Both compromised ⇒ unbacked mint. See `offchain/`.
2. **The owner Safe is part of the cross-chain attack surface.** As LZ `delegate`
   (2-of-3 on each chain) it can swap the DVN set, quorum, or libraries — i.e.
   reconfigure the very thing in (1). It can also `setPeer` (add a new mint origin),
   `setMinter`+`mint`, and `syncSupplyAllChains`.
3. **`MAX_SUPPLY` is not a hard global cap.** `supplyAllChains` is a per-chain,
   owner-resettable counter (live values disagree: 999.43M vs 990.17M, neither = the
   true 1.000B circulating). Owner can `syncSupplyAllChains(0)` → mint up to 1B **per
   chain**. See `state/` §2.
4. **The ETH `multisig` is a single EOA**, despite the name — whitelist/transfer-timing
   control on Ethereum sits behind one key (on BSC the same role is a 4-of-6 Safe).
5. **No active minters right now**; `mint()` reverts for everyone until the owner
   re-adds one (empirically confirmed). Minting is a latent, two-step owner power.
6. **Integrity clean:** all OpenZeppelin (v5.4.0, 11 files) and LayerZero OApp/OFT
   (9 files) code is byte-identical to upstream. Only `PieverseOFT.sol` is custom.
7. **The bridge is live and its ledger balances:** 737 mints on ETH, all from BSC;
   net +9.28M PIEVERSE on ETH exactly equals BSC's supply loss.

*No exploitability assessment is made here — this repo exists so the next step can
make one without returning to a block explorer.*
