const { ethers } = require("./chain.js");
const fs=require("fs");
const KEY="R6PYYNEX4CNFAXX4YX3K8W4NXSBGGG4QGJ";
const abi=ethers.AbiCoder.defaultAbiCoder();
const OFT="0x0e63b9c287e32a05e6b9ab8ee8df88a2760225a9";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const T_Received=ethers.id("OFTReceived(bytes32,uint32,address,uint256)");
const T_Sent=ethers.id("OFTSent(bytes32,uint32,address,uint256,uint256)");
const T_Owner=ethers.id("OwnershipTransferred(address,address)");
const T_Minter=ethers.id("MinterUpdated(address,bool)");
async function esLogs(chain,addr,topic0){
  const u=new URL("https://api.etherscan.io/v2/api");
  u.searchParams.set("chainid",chain);u.searchParams.set("module","logs");u.searchParams.set("action","getLogs");
  u.searchParams.set("address",addr);u.searchParams.set("fromBlock","0");u.searchParams.set("toBlock","latest");u.searchParams.set("topic0",topic0);u.searchParams.set("apikey",KEY);
  for(let a=0;a<5;a++){const r=await(await fetch(u.toString())).json(); if(Array.isArray(r.result))return r.result; if((r.message||"").includes("No records"))return []; await sleep(1500);} return null;
}
(async()=>{
  const out={};
  for(const [chain,label] of [[1,"ethereum"],[56,"bsc"]]){
    const own=await esLogs(chain,OFT,T_Owner); await sleep(800);
    const mint=await esLogs(chain,OFT,T_Minter); await sleep(800);
    const rec=await esLogs(chain,OFT,T_Received); await sleep(800);
    const sent=await esLogs(chain,OFT,T_Sent); await sleep(800);
    out[label]={
      ownershipTransfers:(own||[]).map(l=>({block:parseInt(l.blockNumber,16),from:"0x"+(l.topics[1]||"").slice(26),to:"0x"+(l.topics[2]||"").slice(26)})),
      minterUpdates:(mint||[]).map(l=>({block:parseInt(l.blockNumber,16),account:"0x"+(l.topics[1]||"").slice(26),value:abi.decode(["bool"],l.data)[0]})),
      OFTReceived_count:rec?rec.length:"ERR",
      OFTReceived_totalLD:rec?rec.reduce((s,l)=>s+abi.decode(["uint256"],l.data)[0],0n).toString():null,
      OFTSent_count:sent?sent.length:"ERR",
      OFTSent_totalLD:sent?sent.reduce((s,l)=>s+abi.decode(["uint256","uint256"],l.data)[0],0n).toString():null,
      OFTReceived_sample:(rec||[]).slice(-3).map(l=>({block:parseInt(l.blockNumber,16),srcEid:parseInt(l.topics[2],16),to:"0x"+(l.topics[3]||"").slice(26),amt:ethers.formatUnits(abi.decode(["uint256"],l.data)[0],18)})),
      OFTSent_sample:(sent||[]).slice(-3).map(l=>{const d=abi.decode(["uint256","uint256"],l.data);return{block:parseInt(l.blockNumber,16),dstEid:parseInt(l.topics[2],16),from:"0x"+(l.topics[3]||"").slice(26),sent:ethers.formatUnits(d[0],18)};}),
    };
    console.log(`[${label}] ownershipTransfers=${out[label].ownershipTransfers.length} minterUpdates=${out[label].minterUpdates.length} OFTReceived=${out[label].OFTReceived_count} OFTSent=${out[label].OFTSent_count}`);
  }
  fs.writeFileSync("events_dump.json",JSON.stringify(out,null,2));
  console.log(JSON.stringify(out,null,2));
})().catch(e=>{console.error("FATAL",e.message);process.exit(1);});
