# UNRESOLVED — what an auditor still cannot fully see

Every item below is something that **bears on the target's security but is not fully
readable from on-chain code**. Each states *what it might be hiding* and *the evidence
that bounds it*. The graph itself is fully resolved (every contract reached is verified
source — see [`README.md`](README.md)); what remains is off-chain trust, one
single-key authority, and a few low-relevance leaf addresses.

Nothing in the **on-chain value path is unverified or undecompiled.** The residual
risk is concentrated off-chain.

---

## 1. Chain discrepancy — target is not on the chain it was labeled with
- **What.** Discovery labeled the target `0x0e63…` as **Base**. On Base the address
  is an **empty EOA (no code)**. The address is a verified `PieverseOFT` on **Ethereum**
  and **BSC** instead. It is also **not** an "AgentToken" and has no tax logic (the
  discovery note's bug class does not apply).
- **What it might hide.** If the discovery pipeline mis-attributed the chain, other
  targets in the same batch could be mis-chained too. For *this* target, the on-chain
  facts here supersede the label.
- **Bounded by.** Multichain `getsourcecode` + `eth_getCode`: verified & code-bearing
  only on chainid 1 and 56; empty EOA (nonce 0) on Base. See
  [`state/raw-evidence/`](state/raw-evidence/).

## 2. The ETH `multisig` authority is a single EOA — `0x7a37945bF6c4a3A9454c4c808080Ba6063304590`
- **What.** On Ethereum the `multisig` state variable (controls `setWhitelisted` and
  `setTransferAllowedTime`) is an **externally-owned account** — a single private key,
  not a multisig contract, despite the name and source comments. It is also the
  original deployer and a signer on all three Safes.
- **What it might hide.** Whoever holds this one key can, on Ethereum, re-enable the
  transfer restriction (set a future `transferAllowedTime`, bounded by a 1-day grace)
  and toggle the whitelist. A single compromised key is a single point of failure for
  those two functions. Its off-chain custody/security is invisible.
- **Bounded by.** `eth_getCode` = `0x` (EOA, confirmed). Powers are limited to
  whitelist + transfer-time (guard simulation confirms it cannot mint, set peers, set
  delegate, or change ownership). On **BSC** the same role is a 4-of-6 Safe, so the
  weakness is Ethereum-specific. `transferAllowedTime` is currently in the past, making
  the gate inert unless moved forward.

## 3. Off-chain DVN operators — the core bridge trust (LayerZero Labs & Google)
- **What.** A destination mint requires attestation by **both** required DVNs, each of
  which runs **off-chain** infrastructure (source-chain watchers + signer keys) that
  cannot be read as bytecode. This is the single most important residual trust.
- **What it might hide.** If both DVN quorums are compromised or collude, they can sign
  a message for a burn that never happened → **unbacked PIEVERSE minted**. The
  off-chain signing infrastructure, key custody, and the DVNs' real source-chain
  observation logic are not on-chain.
- **Bounded by.** On-chain: each DVN is a **2-of-3** ECDSA multisig (`quorum=2`,
  `signerSize=3`, read live); required set is **2-of-2 with 0 optional**; concrete
  signer/admin addresses recovered (ETH fully; see
  [`behavior/RECOVERED-BEHAVIOR.md`](behavior/RECOVERED-BEHAVIOR.md) §C). Historical:
  all 737 ETH mints came from the one configured peer (BSC) and the cross-chain
  mint/burn ledger balances to the token — **no past divergence observed** (bounds the
  past only). Full analysis in [`offchain/LAYERZERO-OFFCHAIN-TRUST.md`](offchain/LAYERZERO-OFFCHAIN-TRUST.md).

## 4. DVN admin/signer sets on BSC not fully enumerated
- **What.** ETH DVN signer & admin sets were enumerated from logs/constructor args.
  The **BSC** DVNs' full admin lists and the Google-BSC initial signer set were not
  exhaustively enumerated (Etherscan log rate-limiting; BSC constructor args not decoded).
- **What it might hide.** A different, larger, or weaker admin set on BSC than on ETH
  could change who can rotate BSC DVN signers.
- **Bounded by.** `quorum=2` / `signerSize=3` confirmed live on **all four** DVN
  instances; DVN code is identical to the ETH DVNs (same verified source hash for LZ
  Labs DVN). The gap is enumeration completeness, not an unread contract.

## 5. The Executor is upgradeable by a LayerZero-controlled ProxyAdmin
- **What.** Both Executors are `OptimizedTransparentUpgradeableProxy` over a verified
  `Executor` impl. The proxy admin (a LayerZero-controlled ProxyAdmin) can replace the
  implementation. That admin address was not resolved to its own governance.
- **What it might hide.** LayerZero could upgrade the executor logic. This is
  infrastructure risk shared by every LZ OApp, not Pieverse-specific.
- **Bounded by.** The executor **cannot forge** a mint (endpoint + peer + DVN checks
  re-run regardless); worst case is censorship/liveness, and `lzReceive` is
  permissionlessly callable for an already-verified message. Impl source is saved & verified.

## 6. Who governs the LayerZero EndpointV2 / message-library registry
- **What.** The `EndpointV2` is a non-proxy verified contract, but LayerZero governance
  controls the registry of valid message libraries and the default configs. That
  governance (LZ multisig/timelock) was not resolved to its own contract.
- **What it might hide.** LayerZero-level governance actions could, in principle, affect
  library availability. Again LZ-wide, not Pieverse-specific.
- **Bounded by.** Pieverse **pins** its send/receive libraries (not default), so a
  default-library change does not silently move this app; only the app's own `delegate`
  (owner Safe) can re-point its libraries. Endpoint/libs source saved & verified.

## 7. Leaf addresses named but not followed into source (low security relevance)
- **DVN price feeds** — `0xC03f31fD86a9077785b7bCf6598Ce3598Fa91113` (ETH),
  `0x7A50b180265eb5347Ce7b92224F0B0Cd6cE0493b` (BSC). Read by the DVNs for **fee
  quoting only**. *Might hide:* mis-priced messaging fees (over/undercharge), **not**
  mint authorization. Not saved.
- **LZ deployment addresses not in Pieverse's configured path** — `lzExecutor`,
  `endpointV2View`, `readLib1002`, `deadDVN` (from LZ metadata). Not referenced by this
  OApp's send/receive config, so outside the value path. Named for completeness only.

## 8. BSC-side cross-chain event history not independently enumerated
- **What.** Only the Ethereum side's `OFTSent`/`OFTReceived` history was enumerated
  (Etherscan rate-limiting on the BSC side).
- **What it might hide.** An asymmetry in BSC-side flow not captured directly.
- **Bounded by.** The two chains' supplies reconcile **exactly** (ETH +9,275,617.078099
  = BSC −9,275,617.078099; sum = 1.000B), which cross-checks the BSC side arithmetically
  without needing its event log.

---

### Not unresolved (recorded so the audit doesn't re-chase them)
- **Executor / all four DVNs initially looked "unverified"** — that was transient
  Etherscan rate-limiting. All are **verified** and saved. (`behavior/` §B.)
- **BSC `multisig` Safe `0xFA99…` shows no source on BscScan** — it is a standard
  Gnosis `SafeProxy`; `masterCopy` = SafeL2 v1.4.1 (verified, saved); owners/threshold
  read live (4-of-6). Resolved by identity, not left opaque.
- **BSC `SendUln302` `0x9F8C…`** — verified, byte-identical to the ETH SendUln302.
