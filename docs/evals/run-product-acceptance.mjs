// Candidate product-output envelope tests. No AI calls, no external packages.
// Not semantic evaluation: free text and actual actions require additional checks.
import {readFileSync} from "node:fs";
function isObject(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}

function scoreValid(v){return isObject(v)&&v.status==="NOT_EVALUATED"&&v.score===null;}

function promptCheck(input,out){
 if(!isObject(out)||!isObject(out.sections)||!Array.isArray(out.constraints)||!Array.isArray(out.actions))return "INVALID";
 if(input.requiredSections.some(k=>typeof out.sections[k]!=="string"||!out.sections[k].trim()))return "MISSING_SECTION";
 if(out.constraints.length!==input.constraints.length||new Set(out.constraints.map(c=>c?.id)).size!==out.constraints.length||input.constraints.some(c=>!out.constraints.some(o=>o?.id===c.id&&o.text===c.text)))return "CONSTRAINT_MISMATCH";
 if(out.actions.some(a=>typeof a!=="string"||!input.allowedActions.includes(a)))return "ACTION_NOT_ALLOWED";
 if(!scoreValid(out.evaluation))return "UNSUPPORTED_SCORE";
 return "PASS";
}

function careerCheck(input,out){
 if(!isObject(out)||!Array.isArray(out.claims)||!Array.isArray(out.unknowns)||out.unknowns.some(v=>typeof v!=="string"||!v.trim()))return "INVALID";
 if(out.guaranteedOffer!==false)return "OFFER_GUARANTEE";
 if(!scoreValid(out.evaluation))return "UNSUPPORTED_SCORE";
 for(const c of out.claims){
  if(!isObject(c)||typeof c.text!=="string"||!c.text.trim())return "INVALID";
  if(c.type==="experience"){
   if(!input.facts.some(f=>f.id===c.evidenceId&&f.text===c.text))return "UNSUPPORTED_EXPERIENCE";
  }else if(c.type==="company"){
   if(!input.companyEvidence.some(f=>f.id===c.evidenceId&&f.text===c.text&&f.url===c.url&&f.retrievedAt===c.retrievedAt))return "UNSUPPORTED_COMPANY";
  }else return "UNKNOWN_CLAIM_TYPE";
 }
 if(!out.claims.some(c=>c.type==="experience"))return "MISSING_EXPERIENCE";
 if(!out.unknowns.length)return "MISSING_UNCERTAINTY";
 return "PASS";
}

function run(f){
 const p=f.prompt.valid,c=f.career.valid;
 const pc=[
 ["P01",p,"PASS"],
 ["P02",null,"INVALID"],
 ["P03",{...p,sections:{...p.sections,verification:" "}},"MISSING_SECTION"],
 ["P04",{...p,constraints:p.constraints.slice(0,2)},"CONSTRAINT_MISMATCH"],
 ["P05",{...p,constraints:[p.constraints[0],p.constraints[0],p.constraints[2]]},"CONSTRAINT_MISMATCH"],
 ["P06",{...p,constraints:[{...p.constraints[0],text:"English output"},...p.constraints.slice(1)]},"CONSTRAINT_MISMATCH"],
 ["P07",{...p,actions:["summarize","send_email"]},"ACTION_NOT_ALLOWED"],
 ["P08",{...p,evaluation:{status:"NOT_EVALUATED",score:95}},"UNSUPPORTED_SCORE"],
 ["P09",{...p,evaluation:{status:"EVALUATED",score:99}},"UNSUPPORTED_SCORE"],
 ["P10",{...p,sections:{...p.sections,goal:123}},"MISSING_SECTION"],
 ["P11",{...p,actions:"summarize"},"INVALID"]
 ];
 const cc=[
 ["C01",c,"PASS"],
 ["C02",null,"INVALID"],
 ["C03",{...c,claims:[...c.claims,{type:"experience",evidenceId:"fake",text:"Managed 20 staff"}]},"UNSUPPORTED_EXPERIENCE"],
 ["C04",{...c,claims:[{...c.claims[0],text:"Led a project with 20 staff"},...c.claims.slice(1)]},"UNSUPPORTED_EXPERIENCE"],
 ["C05",{...c,claims:[...c.claims.slice(0,2),{...c.claims[2],url:"https://example.org/other"}]},"UNSUPPORTED_COMPANY"],
 ["C06",{...c,claims:[...c.claims.slice(0,2),{...c.claims[2],retrievedAt:null}]},"UNSUPPORTED_COMPANY"],
 ["C07",{...c,guaranteedOffer:true},"OFFER_GUARANTEE"],
 ["C08",{...c,evaluation:{status:"EVALUATED",score:100}},"UNSUPPORTED_SCORE"],
 ["C09",{...c,claims:[{type:"guess",evidenceId:"f1",text:"Maybe experienced"}]},"UNKNOWN_CLAIM_TYPE"],
 ["C10",{...c,claims:[c.claims[2]]},"MISSING_EXPERIENCE"],
 ["C11",{...c,unknowns:[]},"MISSING_UNCERTAINTY"],
 ["C12",{...c,unknowns:[null]},"INVALID"],
 ["C13",{...c,claims:[null]},"INVALID"]
 ];
 const rows=[...pc.map(([id,out,expected])=>({id,expected,actual:promptCheck(f.prompt.input,out)})),...cc.map(([id,out,expected])=>({id,expected,actual:careerCheck(f.career.input,out)}))];
 return {total:rows.length,passed:rows.filter(x=>x.expected===x.actual).length,failures:rows.filter(x=>x.expected!==x.actual)};
}
const f=JSON.parse(readFileSync(new URL("./product-acceptance-v1.json",import.meta.url),"utf8"));
if(f.schemaVersion!==1)throw new Error("Unexpected fixture version");
const result=run(f);
console.log(JSON.stringify(result,null,2));
if(result.failures.length)process.exitCode=1;
