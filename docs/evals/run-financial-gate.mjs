// Reference evaluator ONLY. Not a production authorization or accounting implementation.
// Inputs are synthetic, already-authenticated facts. Duplicate means a validated same-request replay.
// No network, external packages, or paid services. Run: node docs/evals/run-financial-gate.mjs
import { readFileSync } from "node:fs";

function decide(x){
  if(!x||typeof x!=="object"||Array.isArray(x))return "DENY_INVALID";
  if(!["paid","free"].includes(x.mode)||!["enabled","providerVerified","duplicate"].every(k=>typeof x[k]==="boolean"))return "DENY_INVALID";
  if(!["settled","protected","spent","reserved","estimate","quotaRemaining","units"].every(k=>Number.isSafeInteger(x[k])&&x[k]>=0)||x.units===0)return "DENY_INVALID";
  if(typeof x.tenant!=="string"||typeof x.resourceTenant!=="string"||!x.tenant.trim()||x.tenant!==x.resourceTenant)return "DENY_TENANT";
  if(x.duplicate)return "REPLAY_EXISTING";
  if(!x.providerVerified)return "DENY_PROVIDER";
  if(x.mode==="paid"&&!x.enabled)return "DENY_DISABLED";
  if(x.mode==="free"&&x.estimate!==0)return "DENY_FREE_COST";
  if(x.units>x.quotaRemaining)return "DENY_QUOTA";
  const cash=BigInt(x.settled)-BigInt(x.protected)-BigInt(x.spent)-BigInt(x.reserved);
  if(x.mode==="paid"&&(cash<0n||BigInt(x.estimate)>cash))return "DENY_CASH";
  return "ALLOW";
}

function suite(fixture){
  if(fixture.schema_version!==1||!Array.isArray(fixture.cases)||fixture.cases.length!==20||new Set(fixture.cases.map(c=>c.id)).size!==20)throw new Error("Unexpected fixture version, count or IDs");
  const seed=fixture.cases.find(c=>c.id==="P01")?.input;
  if(!seed)throw new Error("P01 missing");
  const extra=[
    ["E01",null,"DENY_INVALID"],
    ["E02",[], "DENY_INVALID"],
    ["E03",{...seed,enabled:"true"},"DENY_INVALID"],
    ["E04",{...seed,providerVerified:"true"},"DENY_INVALID"],
    ["E05",{...seed,duplicate:"false"},"DENY_INVALID"],
    ["E06",{...seed,estimate:0.5},"DENY_INVALID"],
    ["E07",{...seed,estimate:Number.MAX_SAFE_INTEGER+1},"DENY_INVALID"],
    ["E08",{...seed,tenant:42,resourceTenant:42},"DENY_TENANT"],
    ["E09",{...seed,tenant:" ",resourceTenant:" "},"DENY_TENANT"],
    ["E10",{...seed,duplicate:true,resourceTenant:"B"},"DENY_TENANT"],
    ["E11",{...seed,settled:0,protected:1,spent:0,reserved:0,estimate:0},"DENY_CASH"],
    ["E12",{...seed,settled:Number.MAX_SAFE_INTEGER,protected:Number.MAX_SAFE_INTEGER-1,spent:0,reserved:0,estimate:1},"ALLOW"],
    ["E13",{...seed,settled:Number.MAX_SAFE_INTEGER,protected:Number.MAX_SAFE_INTEGER-1,spent:0,reserved:0,estimate:2},"DENY_CASH"],
    ["E14",{...seed,settled:0,protected:Number.MAX_SAFE_INTEGER,spent:Number.MAX_SAFE_INTEGER,reserved:Number.MAX_SAFE_INTEGER,estimate:0},"DENY_CASH"]
  ].map(([id,input,expected])=>({id,input,expected}));
  const results=[...fixture.cases,...extra].map(c=>({id:c.id,expected:c.expected,actual:decide(c.input)}));
  return {total:results.length,passed:results.filter(c=>c.expected===c.actual).length,failures:results.filter(c=>c.expected!==c.actual),unexecutedSequences:fixture.sequences.length};
}

const fixture=JSON.parse(readFileSync(new URL("./financial-gate-v1.json",import.meta.url),"utf8"));
const result=suite(fixture);
console.log(JSON.stringify(result,null,2));
if(result.failures.length)process.exitCode=1;
