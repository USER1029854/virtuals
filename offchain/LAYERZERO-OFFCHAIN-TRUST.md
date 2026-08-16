# Off-Chain Trust in the Pieverse OFT Value Path

A LayerZero OFT is a **bridge**. On the destination chain, `PieverseOFT._credit`
**mints** new tokens whenever `lzReceive` is delivered by the endpoint from a
trusted peer. No source-chain burn is re-checked on the destination — the
destination trusts the LayerZero message. Therefore the security of the token's
supply on each chain rests on **who decides that "a burn happened on the source
chain,"** and that decision is made **off-chain**.

This file names every off-chain component in the trust path, states exactly what it
decides, what breaks if it decides wrongly or is compromised, and the on-chain
evidence that bounds its real behavior. None of this is visible in the token's own
source; an audit that reads only `PieverseOFT.sol` and walks the contract graph
outward will not see it.

---

## The mint condition, precisely

A mint of amount `A` to recipient `R` on Ethereum occurs iff the LZ EndpointV2
(`0x1a44…`) calls `PieverseOFT.lzReceive(origin, guid, msg,…)` and:

1. `msg.sender == endpoint` (enforced on-chain — verified, see guard map), **and**
2. `origin.sender == peers[origin.srcEid]` — i.e. the message claims to come from
   the **BSC** PieverseOFT `0x0e63…` (enforced on-chain — verified), **and**
3. the endpoint's `ReceiveUln302` has recorded that the message was **verified** by
   the **required DVN set**, and the **executor** submitted it for execution.

Steps 1–2 are trustless contract checks. **Step 3 is the off-chain trust.** The
`payloadHash` that the ULN checks was written on-chain by the DVNs — but *what the
DVNs signed* (that a matching burn really happened on BSC) is an off-chain judgement.

---

## Component 1 — the required DVNs (Decentralized Verifier Networks)

**What they are.** Two independent verifier services are configured as **required**
for the ETH↔BSC path, with **zero optional** DVNs, i.e. a strict **2-of-2**:

| DVN | ETH address | BSC address | Operator |
|---|---|---|---|
| LayerZero Labs DVN | `0x589dEDbD617e0CBcB916A9223F4d1300c294236b` | `0xfD6865c841c2d64565562fCc7e05e619A30615f0` | LayerZero Labs |
| Google `VerifierNetwork` | `0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc` | `0xD56e4eAb23cb81f43168F9F45211Eb027b9aC7cc` (same addr) | Google Cloud |

(Operator names from LayerZero's published metadata; the DVN contracts are verified
and saved under [`../contracts/downstream/layerzero/dvn/`](../contracts/downstream/layerzero/dvn/).)

**What they decide.** Each DVN runs off-chain infrastructure that watches the
**source** chain, waits the configured block confirmations (64 for BSC→ETH), decides
that "PieverseOFT on BSC emitted a packet burning amount `A` to `R` on ETH," and
writes a signed verification on the **destination** chain's ULN. The message is
accepted only when **both** required DVNs have verified the identical `payloadHash`.

**Failure modes.**

- **Both DVNs sign a false message (collude or are both compromised).** The ULN
  accepts it; `lzReceive` runs; **PIEVERSE is minted on the destination with no
  corresponding burn on the source.** This is unbacked inflation / direct theft of
  value from every holder, and it is invisible to anyone who audited only the token.
  This is the canonical bridge failure: the destination's notion of "a deposit
  happened" diverging from what really happened on the source.
- **Either DVN stalls / refuses** (liveness). With 0 optional DVNs and both required,
  a single DVN outage **halts** the pathway. No safety loss, but funds "in flight"
  (already burned on the source) cannot be minted on the destination until it recovers.
  There is no alternate DVN quorum to route around it.

**On-chain evidence that bounds their real behavior.**

- Each DVN is itself a **2-of-3 ECDSA multisig** over off-chain signer keys
  (`MultiSig.sol` → `quorum()=2`, `signerSize()=3`, read live). So forging a message
  through *one* DVN requires 2 of that DVN's 3 signer keys; forging a *mint* requires
  doing so on **both** DVNs simultaneously.
- Concrete signer/admin sets were recovered on-chain (see
  [`../behavior/RECOVERED-BEHAVIOR.md`](../behavior/RECOVERED-BEHAVIOR.md) §C):
  LZ Labs DVN signers `0x0342…/0x9b16…/0x238f…`; Google DVN signers
  `0x0D09…/0x94bC…/0xDdBD…`, admins `0x5EE2…/0x5b1D…/0x21C3…`.
- **Observable history is consistent with honest operation:** all **737** historical
  `OFTReceived` mints on Ethereum carry `srcEid = 30102` (BSC) — i.e. every mint came
  from the one configured peer — and the total minted on ETH (+9,275,617.08 PIEVERSE)
  exactly equals the supply **burned** on BSC (100M → 90.72M). The mint/burn ledger
  balances across the two chains to the token, with no unexplained destination mint.
  (This is evidence, not proof: it shows no *past* divergence, and says nothing about
  what a future compromised 2-of-2 could do.)

**Who can change the DVN set.** The `delegate` (= the token **owner Safe**, 2-of-3 on
each chain — see below) can call the endpoint to change the required DVNs, the quorum,
or swap the message libraries. So the DVN security is only as strong as the owner Safe:
a 2-of-3 signer set could reconfigure the path to a single attacker-controlled DVN and
then forge mints. This makes the owner Safe part of the **cross-chain** attack surface,
not just the token's admin.

---

## Component 2 — the Executor

**Address:** ETH `0x173272739…` (impl `0xfe9ab78…`), BSC `0x3ebD570…` (impl
`0x43c672…`). Verified `Executor` behind an `OptimizedTransparentUpgradeableProxy`.

**What it decides.** The executor is the off-chain party that, after DVN verification,
calls `endpoint.lzReceive(...)` to actually execute delivery (and pays destination
gas, reimbursed from the sender's fee). It chooses **whether and when** to execute a
verified message and with how much gas.

**Failure modes.**

- The executor **cannot forge** a message — `lzReceive` re-checks endpoint+peer and
  the ULN re-checks DVN verification. A malicious executor can at most **withhold
  execution** (liveness) or execute with wrong gas (mitigated by enforced options /
  `maxMessageSize = 10000`). Anyone can permissionlessly call `lzReceive` for an
  already-verified message, so executor censorship is recoverable.
- It **is upgradeable** (transparent proxy). The proxy admin (a LayerZero-controlled
  ProxyAdmin, not Pieverse) can replace the executor implementation. This is LZ
  infrastructure risk shared by all LZ OApps, listed in
  [`../UNRESOLVED.md`](../UNRESOLVED.md) as a named off-chain/authority dependency.

---

## Component 3 — the LayerZero message-delivery assumption itself

Beyond the specific workers, the OFT inherits LayerZero V2's general trust model:

- **The endpoint + message libraries are canonical LZ contracts** (verified, saved,
  and — for the app-facing OApp/OFT glue — byte-identical to upstream; see
  [`../integrity/`](../integrity/)). No app-level tampering.
- **Ordering / replay:** the ULN's nonce+`payloadHash` machinery prevents replay and
  double-execution; `PieverseOFT` uses the default (unordered) nonce. This is standard
  and lives in the verified `ReceiveUln302` / `EndpointV2` source in the tree.
- **The off-chain relayer/indexer role is fused into the DVNs + executor above** —
  there is no *separate* Pieverse backend, indexer, or signing service in the path.
  The token has **no bespoke off-chain component of its own**; all off-chain trust is
  LayerZero's DVN/executor stack described here. (Contrast with systems that add a
  private backend key — none exists here, which is itself a finding worth stating.)

---

## One-line trust statement for the auditor

> The supply integrity of PIEVERSE on each chain depends on **two off-chain verifier
> operators (LayerZero Labs and Google Cloud), each a 2-of-3 signer multisig, both
> required and neither optional** — plus the **token owner Safe (2-of-3)**, which as
> LayerZero `delegate` can rewrite that DVN requirement at will. Compromise of *both*
> DVN quorums, **or** of the owner Safe, is sufficient to mint unbacked PIEVERSE on a
> destination chain. Historical on-chain flow shows the ledger has balanced to the
> token so far, but that bounds the past, not the trust.
