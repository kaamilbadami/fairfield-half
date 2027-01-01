import release from "./release.js";
export {release};
export function parseRelease(source){
 const match=String(source).trim().match(/^export default (\{[\s\S]*\});$/);
 if(!match)throw new Error("Invalid release");
 const value=JSON.parse(match[1]);
 if(typeof value.version!=="string"||!Number.isFinite(Date.parse(value.version))||!/^\d{14}$/.test(value.databaseVersion))throw new Error("Invalid release");
 return value;
}
export function compareRelease(remote,current=release){
 const a=Date.parse(remote.version),b=Date.parse(current.version);
 return a>b?"available":a===b?"current":"unknown";
}
export function databaseStatus(actual,required=release.databaseVersion){
 if(actual===null)return "pending";
 if(typeof actual!=="string"||!/^\d{14}$/.test(actual))return "unknown";
 return actual>=required?"ready":"pending";
}
export async function fetchRelease(){
 const url=new URL("./release.js",import.meta.url);
 url.searchParams.set("ff-update",String(Date.now()));
 const response=await fetch(url,{cache:"no-store"});
 if(!response.ok)throw new Error("Could not check for updates");
 return parseRelease(await response.text());
}
