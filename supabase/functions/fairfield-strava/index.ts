import {easternClock,reminderWindow,validSubscription,sendReminder,deliverPush} from "./reminders.ts";
import {easternDate,dayShift,validDate,monday,epochBounds,normalizeRuns,publicRuns,allowedScope} from "./core.ts";
const BASE=Deno.env.get("SUPABASE_URL")||"";
const SERVICE=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const ANON=Deno.env.get("SUPABASE_ANON_KEY")||"";
const ID=Deno.env.get("STRAVA_CLIENT_ID")||"";
const SECRET=Deno.env.get("STRAVA_CLIENT_SECRET")||"";
const APP="https://kaamilbadami.github.io/fairfield-half/";
const ORIGIN=new URL(APP).origin;
const FN=BASE+"/functions/v1/fairfield-strava";
const API=Deno.env.get("STRAVA_API_BASE")||"https://www.strava.com/api/v3";
const OWNER="86929126";
const CORS={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Headers":"authorization,apikey,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Vary":"Origin","Cache-Control":"no-store","Referrer-Policy":"no-referrer"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...CORS,"Content-Type":"application/json"}});
class Failure extends Error{constructor(message,status=503){super(message);this.status=status;}}
const eq=v=>"eq."+String(v);
const query=(path,args={})=>path+"?"+new URLSearchParams(args);
async function rest(path,method="GET",body=undefined,prefer=""){
 const res=await fetch(BASE+"/rest/v1/"+path,{method,headers:{apikey:SERVICE,Authorization:"Bearer "+SERVICE,"Content-Type":"application/json",...(prefer?{Prefer:prefer}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
 if(!res.ok)throw new Failure("Database unavailable. Try again shortly.");
 const t=await res.text();return t?JSON.parse(t):null;
}
const rpc=(name,body)=>rest("rpc/"+name,"POST",body);
const one=async(table,params)=>((await rest(query(table,params)))||[])[0]||null;
const control=()=>one("ff_strava_control",{id:"eq.1"});
const connection=(uid)=>one("ff_strava_connections",{user_id:eq(uid)});
const forget=(uid)=>rest(query("ff_strava_connections",{user_id:eq(uid)}),"DELETE");
async function user(req){
 const header=req.headers.get("authorization")||"";if(!/^Bearer\s+[^\s]+$/i.test(header))throw new Failure("Sign in first.",401);
 const response=await fetch(BASE+"/auth/v1/user",{headers:{apikey:ANON,Authorization:header}});
 if(!response.ok)throw new Failure("Sign in again.",401);
 const data=await response.json();if(!data.id)throw new Failure("Sign in again.",401);return data.id;
}
async function strava(url,options={}){
 const res=await fetch(url,{...options,signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw new Failure(res.status===401?"Strava authorization expired.":res.status===429?"Strava is temporarily rate limited.":"Strava request failed. Try again shortly.",res.status===401?401:503);
 const t=await res.text();return t?JSON.parse(t):null;
}
const form=(values)=>({method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(values)});
async function exchange(values){
 const result=await strava("https://www.strava.com/oauth/token",form({client_id:ID,client_secret:SECRET,...values}));
 if(!result?.access_token||!result.refresh_token||!Number.isFinite(Number(result.expires_at)))throw new Failure("Strava returned incomplete authorization.");
 return result;
}
async function revokeToken(token){
 await strava("https://www.strava.com/oauth/revoke",{...form({token,token_type_hint:"refresh_token"}),headers:{"Content-Type":"application/x-www-form-urlencoded",Authorization:"Basic "+btoa(ID+":"+SECRET)}});
}
async function claim(uid){
 const lock=crypto.randomUUID(),c=await rpc("ff_strava_claim",{p_user:uid,p_lock:lock});
 if(!c)return null;return {...c,lock_id:lock};
}
async function unlock(c){await rest(query("ff_strava_connections",{user_id:eq(c.user_id),lock_id:eq(c.lock_id)}),"PATCH",{lock_id:null,lock_until:null}).catch(()=>{});}
async function refreshToken(c){
 if(Number(c.expires_at)>Date.now()/1000+300)return c;
 let result;
 try{result=await exchange({grant_type:"refresh_token",refresh_token:c.refresh_token});}
 catch(e){if(e.status===401)await rest(query("ff_strava_connections",{user_id:eq(c.user_id),lock_id:eq(c.lock_id)}),"DELETE");throw e;}
 const patch={access_token:result.access_token,refresh_token:result.refresh_token,expires_at:Number(result.expires_at)};
 const rows=await rest(query("ff_strava_connections",{user_id:eq(c.user_id),lock_id:eq(c.lock_id)}),"PATCH",patch,"return=representation");
 if(!rows?.length)throw new Failure("Connection changed. Try again.");
 return {...c,...patch};
}
async function fetchWeek(c,from,to){
 const dates=epochBounds(from,to),activities=[];
 for(let page=1;page<=5;page++){
  const url=API+"/athlete/activities?"+new URLSearchParams({after:String(dates.after),before:String(dates.before),per_page:"200",page:String(page)});
  const batch=await strava(url,{headers:{Authorization:"Bearer "+c.access_token}});
  if(!Array.isArray(batch))throw new Failure("Unexpected Strava response.");
  activities.push(...batch);if(batch.length<200)return normalizeRuns(activities,from,to,c.athlete_id);
 }
 throw new Failure("Too many activities in this week. Contact the app owner.");
}
async function sync(uid,week=monday()){
 if(!validDate(week)||monday(week)!==week||week>monday())return false;
 const ctl=await control();if(!ctl?.subscription_id)throw new Failure("Strava webhook setup is not finished.");
 const c0=await claim(uid);if(!c0)return false;
 try{
  const start=await rpc("ff_strava_start",{p_user:uid});
  if(!start||dayShift(week,6)<start)return true;
  const from=week<start?start:week,to=dayShift(week,6)<easternDate()?dayShift(week,6):easternDate();
  if(from>to)return true;
  const c=await refreshToken(c0);
  const runs=await fetchWeek(c,from,to);
  return await rpc("ff_strava_replace",{p_user:uid,p_lock:c.lock_id,p_from:from,p_to:to,p_runs:runs,p_current:week===monday()});
 }catch(e){
  // Token revoked or invalid; remove only this connection and its cached data.
  if(e.status===401)await rest(query("ff_strava_connections",{user_id:eq(uid),lock_id:eq(c0.lock_id)}),"DELETE").catch(()=>{});
  throw e;
 }finally{await unlock(c0);}
}
async function status(uid,week){
 const c=await connection(uid),ctl=await control();
 if(!c)return {connected:false,webhookReady:!!ctl?.subscription_id,runs:[],week};
 if(!validDate(week)||monday(week)!==week)throw new Failure("Choose a valid week.",400);
 const rows=await rest(query("ff_strava_runs",{user_id:eq(uid),activity_date:"gte."+week,and:"(activity_date.lte."+dayShift(week,6)+",fetched_at.gt."+new Date(Date.now()-6*86400000).toISOString()+")",select:"activity_id,activity_date,meters,fetched_at",order:"activity_date.desc,activity_id.desc"}));
 return {connected:true,webhookReady:!!ctl?.subscription_id,canSetup:c.athlete_id===OWNER,lastSync:c.last_sync,runs:publicRuns(rows||[]),week};
}
async function registerWebhook(){
 const ctl=await control();if(!ctl)throw new Failure("Database setup is not finished.");
 if(ctl.subscription_id)return;
 const result=await strava(API+"/push_subscriptions",form({client_id:ID,client_secret:SECRET,callback_url:FN+"/webhook/"+ctl.webhook_key,verify_token:ctl.webhook_key}));
 if(!result?.id)throw new Failure("Webhook registration did not complete.");
 await rest("ff_strava_control?id=eq.1","PATCH",{subscription_id:String(result.id)});
}
function redirect(result){return new Response(null,{status:303,headers:{Location:APP+"?strava="+encodeURIComponent(result),"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});}
async function callback(url){
 const state=url.searchParams.get("state")||"";
 if(!/^[a-f0-9-]{72}$/.test(state))return redirect("error");
 const rows=await rest(query("ff_strava_states",{state:eq(state),expires_at:"gt."+new Date().toISOString()}),"DELETE",undefined,"return=representation");
 const uid=rows?.[0]?.user_id;
 if(!uid||url.searchParams.has("error")||!url.searchParams.get("code")||!allowedScope(url.searchParams.get("scope")))return redirect("cancelled");
 if(!await rpc("ff_strava_start",{p_user:uid}))return redirect("error");
 if(await connection(uid))return redirect("connected");
 let result;
 try {
  result=await exchange({grant_type:"authorization_code",code:url.searchParams.get("code")});
  const athlete=String(result?.athlete?.id||"");if(!/^\d+$/.test(athlete))throw new Failure("Invalid athlete.");
  const conflict=await one("ff_strava_connections",{athlete_id:eq(athlete),select:"user_id"});
  // Never transfer or revoke another Fairfield Half account's connection.
  if(conflict)return redirect("already-linked");
  await rest("ff_strava_connections","POST",{user_id:uid,athlete_id:athlete,access_token:result.access_token,refresh_token:result.refresh_token,expires_at:Number(result.expires_at),scope:url.searchParams.get("scope")});
  if(athlete===OWNER)await registerWebhook().catch(()=>{});
  await sync(uid).catch(()=>{});
  return redirect("connected");
 }catch{return redirect("error");}
}
async function webhook(req,url,key){
 const ctl=await control();
 if(!ctl||key!==ctl.webhook_key)return json({error:"Not found"},404);
 if(req.method==="GET"){
  if(url.searchParams.get("hub.mode")!=="subscribe"||url.searchParams.get("hub.verify_token")!==ctl.webhook_key||!url.searchParams.get("hub.challenge"))return json({error:"Forbidden"},403);
  return json({"hub.challenge":url.searchParams.get("hub.challenge")});
 }
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const e=await req.json();if(String(e.subscription_id)!==ctl.subscription_id)return json({error:"Forbidden"},403);
 const task=(async()=>{
  const c=await one("ff_strava_connections",{athlete_id:eq(String(e.owner_id)),select:"user_id"});
  if(!c)return;
  if(e.object_type==="athlete"&&String(e.updates?.authorized)==="false"){await forget(c.user_id);return;}
  if(e.object_type==="activity"&&["create","update","delete"].includes(e.aspect_type)){
   // Invalidate cached weeks on any event; authoritative listing reconciles changes and deletions.
   await rpc("ff_strava_invalidate",{p_user:c.user_id});
   await sync(c.user_id).catch(()=>{});
  }
 })().catch(()=>{});
 // The acknowledgement must not wait for upstream Strava requests.
 if(typeof EdgeRuntime!=="undefined")EdgeRuntime.waitUntil(task);else await task;
 return json({ok:true});
}
async function cron(req){
 const ctl=await control();if(req.method!=="POST"||!ctl||req.headers.get("x-sync-key")!==ctl.cron_key)return json({error:"Forbidden"},403);
 if(!ctl.subscription_id)return json({ok:true,configured:false});
 const all=await rest("ff_strava_connections?select=user_id&limit=10");
 const clock=easternClock(),week=monday(clock.date);
 const results=await Promise.allSettled(all.map(async ({user_id:uid})=>{
  const synced=await sync(uid,week);
  // Reconcile the previous week through Wednesday, including Sunday runs
  // uploaded late. Do not send anything if the prerequisite sync failed.
  let previous=null;
  if(["Mon","Tue","Wed"].includes(clock.weekday)){
   const prevWeek=dayShift(week,-7);
   try{if(await sync(uid,prevWeek))previous=await rpc("ff_daily_data",{p_user:uid,p_week:prevWeek});}catch{}
  }
  if(!synced)return false;
  try{
   const prefs=await one("ff_reminder_preferences",{user_id:eq(uid)});
   if(reminderWindow(prefs,clock)){
    const current=await rpc("ff_daily_data",{p_user:uid,p_week:week});
    await sendReminder({uid,rest,rpc,query,eq,clock,current,previous,prefs});
   }
  }catch{/* No notification on unavailable data or push setup. */}
  return true;
 }));
 return json({ok:true,synced:results.filter(r=>r.status==="fulfilled"&&r.value===true).length});
}
async function handler(req){
 try{
  const url=new URL(req.url),route=url.pathname.split("/fairfield-strava")[1]||"";
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:CORS});
  if(!BASE||!SERVICE||!ANON||!ID||!SECRET)return json({error:"Strava setup is not finished."},503);
  if(route==="/callback"&&req.method==="GET")return await callback(url);
  if(route.startsWith("/webhook/"))return await webhook(req,url,route.slice("/webhook/".length));
  if(route==="/cron")return await cron(req);
  if(route!==""&&route!=="/")return json({error:"Not found"},404);
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  if(req.headers.get("origin")&&req.headers.get("origin")!==ORIGIN)return json({error:"Forbidden"},403);
  const uid=await user(req),body=await req.json(),week=body.week||monday();
  if(!["disconnect","push-remove"].includes(body.action)&&!await rpc("ff_strava_start",{p_user:uid}))throw new Failure("Join a group first.",403);
  switch(body.action){
   case "status":return json(await status(uid,week));
   case "push-config":{
    // Membership is checked by the same owner-only daily RPC.
    await rpc("ff_daily_data",{p_user:uid,p_week:monday()});
    const publicKey=Deno.env.get("VAPID_PUBLIC_KEY")||"";
    return json({configured:!!(publicKey&&Deno.env.get("VAPID_PRIVATE_KEY")&&Deno.env.get("VAPID_SUBJECT")),publicKey});
   }
   case "push-device":{
    if(typeof body.endpoint!=="string"||body.endpoint.length>2048)throw new Failure("Invalid subscription.",400);
    return json({registered:!!await one("ff_push_subscriptions",{user_id:eq(uid),endpoint:eq(body.endpoint),select:"id"})});
   }
   case "push-register":{
    const sub=body.subscription;
    if(!validSubscription(sub))throw new Failure("Unsupported push subscription.",400);
    if(!Deno.env.get("VAPID_PUBLIC_KEY")||!Deno.env.get("VAPID_PRIVATE_KEY")||!Deno.env.get("VAPID_SUBJECT"))throw new Failure("Notifications are not configured yet.",503);
    if(!await rpc("ff_push_register",{p_user:uid,p_endpoint:sub.endpoint,p_key:sub.keys.p256dh,p_auth:sub.keys.auth}))throw new Failure("This device subscription is already registered or the five-device limit was reached. Remove an old device and try again.",409);
    return json({registered:true});
   }
   case "push-test":{
    if(typeof body.endpoint!=="string"||body.endpoint.length>2048)throw new Failure("Invalid subscription.",400);
    const device=await rpc("ff_push_test_claim",{p_user:uid,p_endpoint:body.endpoint});
    if(!device)throw new Failure("Enable notifications first, or wait 10 minutes between tests.",429);
    try{await deliverPush(device,{title:"Fairfield Half",body:"Notifications are working on this device.",tag:"ff-test"});}
    catch(e){if([404,410].includes(e?.statusCode))await rest(query("ff_push_subscriptions",{id:eq(device.id),user_id:eq(uid)}),"DELETE");throw new Failure("Test could not be delivered. Re-enable notifications and try again.");}
    return json({accepted:true});
   }
   case "push-remove":{
    if(typeof body.endpoint!=="string"||body.endpoint.length>2048)throw new Failure("Invalid subscription.",400);
    await rest(query("ff_push_subscriptions",{user_id:eq(uid),endpoint:eq(body.endpoint)}),"DELETE");
    return json({removed:true});
   }
   case "begin":{
    if(await connection(uid))throw new Failure("Disconnect the existing Strava account first.",409);
    // Use a one-time state bound to this authenticated Fairfield account. No secrets go to the browser.
    await rest(query("ff_strava_states",{user_id:eq(uid)}),"DELETE");
    const state=crypto.randomUUID()+crypto.randomUUID();
    await rest("ff_strava_states","POST",{state,user_id:uid});
    const dest="https://www.strava.com/oauth/authorize?"+new URLSearchParams({client_id:ID,redirect_uri:FN+"/callback",response_type:"code",approval_prompt:"auto",scope:"read,activity:read",state});
    return json({url:dest});
   }
   case "sync":{
    if(!await connection(uid))throw new Failure("Connect Strava first.",400);
    if(!validDate(week)||monday(week)!==week||week>monday())throw new Failure("Choose a current or past week.",400);
    const synced=await sync(uid,week);
    return json({...await status(uid,week),synced});
   }
   case "setup-webhook":{
    if((await connection(uid))?.athlete_id!==OWNER)throw new Failure("Only the app owner can finish webhook setup.",403);
    await registerWebhook();await sync(uid);return json(await status(uid,week));
   }
   case "disconnect":{
    const c=await claim(uid);if(!c){if(await connection(uid))throw new Failure("A sync is running. Try again shortly.",409);return json({connected:false,runs:[],week});}
    try{await revokeToken(c.refresh_token);await rest(query("ff_strava_connections",{user_id:eq(uid),lock_id:eq(c.lock_id)}),"DELETE");}
    finally{await unlock(c);}
    return json({connected:false,runs:[],week});
   }
   default:return json({error:"Unknown action"},400);
  }
 }catch(e){return json({error:e instanceof Failure?e.message:"Request failed. Try again shortly."},e instanceof Failure?e.status:503);}
}
Deno.serve(handler);

