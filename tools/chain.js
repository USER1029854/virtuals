// Proxy-aware on-chain reader: ethers for ABI/keccak, undici for proxied fetch transport.
const { ethers } = require("ethers");
const { ProxyAgent, setGlobalDispatcher } = require("undici");

if (process.env.HTTPS_PROXY) setGlobalDispatcher(new ProxyAgent(process.env.HTTPS_PROXY));

const RPCS = {
  1: "https://ethereum-rpc.publicnode.com",
  56: "https://bsc-rpc.publicnode.com",
  8453: "https://mainnet.base.org",
};
const abi = ethers.AbiCoder.defaultAbiCoder();

let _id = 1;
async function rpc(chainid, method, params) {
  const url = RPCS[chainid];
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: _id++, method, params }),
      });
      const j = await res.json();
      if (j.error) {
        // Execution-level error (revert, etc.): do NOT retry — surface immediately.
        const err = new Error("RPC_EXEC_ERROR");
        err.rpcError = j.error;
        throw err;
      }
      return j.result;
    } catch (e) {
      if (e.rpcError) throw e;            // don't retry execution errors
      if (i === 4) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

// call(chainid, to, "sig(types)->(rettypes)", [args]) -> decoded array
async function call(chainid, to, sig, args = [], block = "latest") {
  const [fn, ret] = sig.split("->").map((s) => s.trim());
  const name = fn.slice(0, fn.indexOf("("));
  const inTypes = fn.slice(fn.indexOf("(") + 1, fn.lastIndexOf(")"));
  const selector = ethers.id(fn.replace(/\s+/g, "")).slice(0, 10);
  const encoded = inTypes.trim()
    ? abi.encode(inTypes.split(",").map((s) => s.trim()), args)
    : "0x";
  const data = selector + encoded.slice(2);
  const result = await rpc(chainid, "eth_call", [{ to, data }, block]);
  if (!ret) return result;
  const retTypes = ret.replace(/^\(|\)$/g, "").split(",").map((s) => s.trim()).filter(Boolean);
  try {
    const dec = abi.decode(retTypes, result);
    return dec.length === 1 ? dec[0] : dec;
  } catch (e) {
    return { raw: result, decodeError: e.message };
  }
}

module.exports = { rpc, call, abi, ethers, RPCS };

// CLI quick test
if (require.main === module) {
  (async () => {
    const OFT = "0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9";
    console.log("name:", await call(1, OFT, "name()->(string)"));
    console.log("symbol:", await call(1, OFT, "symbol()->(string)"));
    console.log("decimals:", (await call(1, OFT, "decimals()->(uint8)")).toString());
    console.log("owner:", await call(1, OFT, "owner()->(address)"));
    console.log("endpoint:", await call(1, OFT, "endpoint()->(address)"));
    console.log("totalSupply:", (await call(1, OFT, "totalSupply()->(uint256)")).toString());
  })().catch((e) => { console.error("ERR", e); process.exit(1); });
}
