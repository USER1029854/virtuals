#!/usr/bin/env python3
"""Reusable helpers for pulling verified source + on-chain data for the audit repo."""
import json, os, sys, time, urllib.request, urllib.parse, urllib.error

ETHERSCAN_KEY = "R6PYYNEX4CNFAXX4YX3K8W4NXSBGGG4QGJ"
BLOCKSCOUT_KEY = "proapi_CXlzRYJyLN9T7Uxugw1KTDV51rjzCrMXVSKTfyf5Tn5CUzrqEWYCSWcXQUiKfmNB_fNH9s"

RPCS = {
    1: "https://ethereum-rpc.publicnode.com",
    56: "https://bsc-rpc.publicnode.com",
    8453: "https://mainnet.base.org",
}
CHAIN_NAMES = {1: "ethereum", 56: "bsc", 8453: "base"}

def _get(url, timeout=40):
    req = urllib.request.Request(url, headers={"User-Agent": "audit/1.0"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode("utf-8", "replace")
        except Exception as e:
            if attempt == 4:
                raise
            time.sleep(1.5 * (attempt + 1))

def es_v2(chainid, params, timeout=40):
    """Call Etherscan V2 unified API."""
    p = dict(params)
    p["chainid"] = chainid
    p["apikey"] = ETHERSCAN_KEY
    url = "https://api.etherscan.io/v2/api?" + urllib.parse.urlencode(p)
    return json.loads(_get(url, timeout))

def rpc(chainid, method, params, timeout=40):
    """JSON-RPC call to a public node for the chain."""
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    req = urllib.request.Request(RPCS[chainid], data=body,
                                 headers={"Content-Type": "application/json", "User-Agent": "audit/1.0"})
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                d = json.loads(r.read().decode())
                return d
        except Exception as e:
            if attempt == 4:
                raise
            time.sleep(1.5 * (attempt + 1))

def get_source(chainid, address):
    """Return the raw result[0] dict from getsourcecode."""
    d = es_v2(chainid, {"module": "contract", "action": "getsourcecode", "address": address})
    if d.get("status") != "1" and not (isinstance(d.get("result"), list)):
        return None
    res = d["result"]
    if isinstance(res, list) and res:
        return res[0]
    return None

def parse_sources(source_field):
    """Return dict {path: content} from the SourceCode field (handles {{...}}, {...}, or flat)."""
    sc = source_field
    if not sc:
        return {}
    s = sc.strip()
    # Double-brace standard-json format
    if s.startswith("{{") and s.endswith("}}"):
        inner = s[1:-1]  # strip one layer -> valid JSON
        obj = json.loads(inner)
        sources = obj.get("sources", {})
        return {path: v.get("content", "") for path, v in sources.items()}
    # Single-brace: could be a plain JSON {sources:...} or {path:{content}}
    if s.startswith("{"):
        try:
            obj = json.loads(s)
            if "sources" in obj and isinstance(obj["sources"], dict):
                return {path: v.get("content", "") for path, v in obj["sources"].items()}
            # maybe {path: {content: ...}}
            out = {}
            ok = True
            for k, v in obj.items():
                if isinstance(v, dict) and "content" in v:
                    out[k] = v["content"]
                else:
                    ok = False
                    break
            if ok and out:
                return out
        except Exception:
            pass
    # Flat single-file source
    return {"__flat__.sol": sc}

def write_sources(sources, outdir):
    """Write {path: content} to outdir, sanitizing absolute/.. path parts."""
    written = []
    for path, content in sources.items():
        # sanitize
        parts = [p for p in path.replace("\\", "/").split("/") if p not in ("", ".", "..")]
        rel = os.path.join(*parts) if parts else "unnamed.sol"
        full = os.path.join(outdir, rel)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w") as f:
            f.write(content)
        written.append(rel)
    return written

if __name__ == "__main__":
    # CLI: fetch.py source <chainid> <address> <outdir>
    cmd = sys.argv[1]
    if cmd == "source":
        chainid = int(sys.argv[2]); addr = sys.argv[3]; outdir = sys.argv[4]
        r = get_source(chainid, addr)
        if not r or not r.get("SourceCode"):
            print("UNVERIFIED or no source")
            sys.exit(2)
        srcs = parse_sources(r["SourceCode"])
        os.makedirs(outdir, exist_ok=True)
        w = write_sources(srcs, outdir)
        meta = {k: r.get(k) for k in ["ContractName","CompilerVersion","OptimizationUsed","Runs","EVMVersion","LicenseType","Proxy","Implementation","ConstructorArguments"]}
        with open(os.path.join(outdir, "_verification_meta.json"), "w") as f:
            json.dump(meta, f, indent=2)
        print(f"ContractName={r.get('ContractName')}  files={len(w)}")
        for f in sorted(w):
            print("  ", f)
