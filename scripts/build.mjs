import {cp, mkdir, writeFile} from "node:fs/promises";
await mkdir("dist", {recursive:true});
await cp("docs","dist",{recursive:true,force:true});
const url=process.env.SUPABASE_URL || "";
const key=process.env.SUPABASE_PUBLISHABLE_KEY || "";
if(key.startsWith("sb_secret_")) throw new Error("Never use a secret Supabase key in the browser.");
if(Boolean(url)!==Boolean(key)) throw new Error("Set both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY, or neither for demo mode.");
if(url && new URL(url).protocol!=="https:") throw new Error("Use an HTTPS Supabase URL.");
if(key.split(".").length===3){ const payload=JSON.parse(Buffer.from(key.split(".")[1],"base64url")); if(payload.role!=="anon") throw new Error("Only the public anon key is allowed."); }
await writeFile("dist/config.js","window.FAIRFIELD_CONFIG = "+JSON.stringify({url,key})+";\n");
console.log(url?"Built connected app.":"Built demo mode (no backend configuration).");
