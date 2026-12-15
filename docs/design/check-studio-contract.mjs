// Narrow reference schema-subset checker; not a full OpenAPI/JSON Schema validator.
import {readFileSync} from "node:fs";
function validate(schema,data,root){
if(schema.$ref){const found=schema.$ref.slice(2).split("/").reduce((v,k)=>v?.[k],root);return !!found&&validate(found,data,root);}
if(schema.oneOf)return schema.oneOf.filter(s=>validate(s,data,root)).length===1;
if(schema.const!==undefined&&data!==schema.const)return false;
if(schema.enum&&!schema.enum.includes(data))return false;
if(schema.type==="string")return typeof data==="string"&&[...data].length>=(schema.minLength??0)&&[...data].length<=(schema.maxLength??Infinity)&&(!schema.pattern||new RegExp(schema.pattern).test(data))&&(!schema.format||schema.format!=="date-time"||(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(data)&&!Number.isNaN(Date.parse(data))));
if(schema.type==="integer")return Number.isSafeInteger(data)&&data>=(schema.minimum??-Infinity)&&data<=(schema.maximum??Infinity);
if(schema.type==="boolean")return typeof data==="boolean";
if(schema.type==="array")return Array.isArray(data)&&(!schema.uniqueItems||new Set(data.map(v=>JSON.stringify(v))).size===data.length)&&data.every(v=>validate(schema.items,v,root));
if(schema.type==="object")return !!data&&typeof data==="object"&&!Array.isArray(data)&&(schema.required??[]).every(k=>Object.prototype.hasOwnProperty.call(data,k))&&Object.entries(data).every(([k,v])=>schema.properties[k]?Object.prototype.hasOwnProperty.call(schema.properties,k)&&validate(schema.properties[k],v,root):schema.additionalProperties!==false);
return false;
}
const read=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),"utf8"));
const api=read("./studio-openapi-draft.json"),vectors=read("./studio-contract-vectors.json");
const results=vectors.map(v=>({id:v.id,ok:validate(api.components.schemas[v.schema],v.value,api)===v.expected}));
let refs=0,missing=[];
function walk(x){if(x&&typeof x==="object"){if(x.$ref){refs++;if(!x.$ref.slice(2).split("/").reduce((v,k)=>v?.[k],api))missing.push(x.$ref);}for(const v of Object.values(x))walk(v);}}
walk(api);
console.log(JSON.stringify({cases:results.length,passed:results.filter(v=>v.ok).length,failed:results.filter(v=>!v.ok),refs,missing},null,2));
if(results.some(v=>!v.ok)||missing.length)process.exitCode=1;
