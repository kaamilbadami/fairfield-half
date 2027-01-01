import {localDate,weekStart,moveDate,cleanName,validateGoal,validateActivity,validateManualCheckIn} from "./model.js";
const config=window.FAIRFIELD_CONFIG||{};
const URL_BASE=String(config.url||"").replace(/\/$/,"");
const KEY=String(config.key||"");
export const connected=!!(URL_BASE&&KEY);
const SESSION_KEY="fairfield-auth-v1", DEMO_KEY="fairfield-demo-v1";
let session;
try{session=JSON.parse(localStorage.getItem(SESSION_KEY)||"null")}catch{session=null}
function setSession(s){session=s; if(s)localStorage.setItem(SESSION_KEY,JSON.stringify(s));else localStorage.removeItem(SESSION_KEY);}
function secureConfig(){
 if(!connected)return;
 if(new URL(URL_BASE).protocol!=="https:"||KEY.startsWith("sb_secret_"))throw new Error("Invalid backend configuration.");
 if(KEY.split(".").length===3){const role=JSON.parse(atob(KEY.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).role;if(role!=="anon")throw new Error("Only a public anon key is allowed.");}
}
async function request(path,body,auth=false){
 secureConfig();
 let token=KEY;if(auth){await refresh();if(!session?.access_token)throw new Error("Please sign in again.");token=session.access_token;}
 let response;
 try{response=await fetch(URL_BASE+path,{method:"POST",headers:{apikey:KEY,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body||{})});}
 catch{throw new Error("Couldn't connect. Check your internet connection and try again.");}
 let result; try{result=await response.json()}catch{result={}};
 if(!response.ok)throw new Error(String(result.msg||result.message||result.error_description||result.error||"Request failed ("+response.status+").").replace(/\bcrew\b/gi,"group"));
 return result;
}
function normalizeSession(res){if(!res.access_token)return null;return {access_token:res.access_token,refresh_token:res.refresh_token,expires_at:Number(res.expires_at)||Math.floor(Date.now()/1000)+Number(res.expires_in||3600),user:res.user};}
let refreshing;
async function refresh(){
 if(!session?.refresh_token)return;
 if(session.expires_at>Date.now()/1000+60)return;
 if(!refreshing)refreshing=request("/auth/v1/token?grant_type=refresh_token",{refresh_token:session.refresh_token}).then(r=>setSession(normalizeSession(r))).catch(err=>{setSession(null);throw err}).finally(()=>refreshing=null);
 await refreshing;
}
export function acceptAuthRedirect(){
 if(!connected)return;
 const hash=new URLSearchParams(location.hash.slice(1));
 if(hash.has("access_token")){setSession(normalizeSession(Object.fromEntries(hash)));history.replaceState(null,"",location.pathname+location.search);}
}
export async function auth(action,email,password){
 const returnTo=new URL("./",window.location.href).href;
 const endpoint=action==="signup"?"/auth/v1/signup?redirect_to="+encodeURIComponent(returnTo):"/auth/v1/token?grant_type=password";
 const result=await request(endpoint,{email,password});
 const s=normalizeSession(result);if(s)setSession(s);
 return !!s;
}
export async function resetPassword(email){await request("/auth/v1/recover",{email});}
export async function signOut(){if(connected){try{await request("/auth/v1/logout",{},true)}catch{}setSession(null);}}
const rpc=(name,args)=>request("/rest/v1/rpc/"+name,args,true);
export async function getSchemaVersion(){try{return await rpc("fairfield_schema_version",{});}catch(e){if(/fairfield_schema_version/.test(e.message)&&/schema cache|could not find/i.test(e.message))return null;throw e;}}
function seed(){
 const w=weekStart(), today=localDate(), n=moveDate(w,1), prior=n>today?w:n;
 const members=[{user_id:"me",name:"You"},{user_id:"d1",name:"Runner 2"},{user_id:"d2",name:"Runner 3"},{user_id:"d3",name:"Runner 4"},{user_id:"d4",name:"Runner 5"}];
 const targets=[[12,3],[24,4],[7,3],[10,3],[5,2]];
 const goals=members.map((m,i)=>({user_id:m.user_id,week_start:w,run_miles:targets[i][0],lift_sessions:targets[i][1]}));
 const activities=[["me","run",4,w,"Easy miles"],["d1","run",7,w,"Morning run"],["d2","run",2,w,"First run of the week"],["d3","lift",0,w,""],["me","lift",0,prior,""],["d1","lift",0,prior,""],["d4","rest",0,prior,"Recovery day"],["d3","run",3,prior,""]].map((a,i)=>({id:"demo-"+i,user_id:a[0],kind:a[1],miles:a[2],activity_date:a[3],note:a[4],created_at:a[3]+"T15:00:00Z",reactions:[]}));
 return {me:"me",crew:{name:"Fairfield Half",invite_code:"DEMO ONLY",id:"demo"},members,goals,activities};
}
function getDemo(){try{const d=JSON.parse(localStorage.getItem(DEMO_KEY))||seed();if(d.crew?.name==="Road to Fairfield")d.crew.name="Fairfield Half";return d}catch{return seed()}}
function saveDemo(d){localStorage.setItem(DEMO_KEY,JSON.stringify(d));return d;}
const demoMutation=fn=>{const d=getDemo();fn(d);return saveDemo(d)};
export function resetDemo(){localStorage.removeItem(DEMO_KEY);return saveDemo(seed())}
export async function getSnapshot(){if(!connected)return saveDemo(getDemo());if(!session)return null;return rpc("fairfield_snapshot",{});}
export async function createCrew(name,crewName){name=cleanName(name);crewName=cleanName(crewName);if(!name||!crewName)throw new Error("Enter your name and a group name.");if(!connected)throw new Error("Demo group only.");return rpc("fairfield_create_crew",{display_name:name,crew_name:crewName});}
export async function joinCrew(name,code){name=cleanName(name);code=String(code).trim().toUpperCase();if(!name||!code)throw new Error("Enter your name and the invite code.");return rpc("fairfield_join_crew",{display_name:name,join_code:code});}
export async function setName(name){name=cleanName(name);if(!name)throw new Error("Enter a name.");if(!connected)return demoMutation(d=>d.members.find(m=>m.user_id===d.me).name=name);return rpc("fairfield_set_name",{display_name:name});}
export async function saveGoal(week,miles,lifts){
 const g=validateGoal(miles,lifts);
 if(!connected)return demoMutation(d=>{d.goals=d.goals.filter(v=>!(v.user_id===d.me&&v.week_start===week));d.goals.push({user_id:d.me,week_start:week,...g});});
 return rpc("fairfield_set_goal",{week_date:week,mile_target:g.run_miles,lift_target:g.lift_sessions});
}
export async function saveActivity(activity,id=null){
 const a=validateActivity(validateManualCheckIn(activity));
 if(!connected)return demoMutation(d=>{if(id){const v=d.activities.find(x=>x.id===id&&x.user_id===d.me);if(!v)throw new Error("Activity not found.");Object.assign(v,a);}else d.activities.push({id:globalThis.crypto?.randomUUID?.()||String(Date.now()),user_id:d.me,...a,created_at:new Date().toISOString(),reactions:[]});});
 const args={activity_kind:a.kind,distance:a.miles,completed_on:a.activity_date,activity_note:a.note,activity_id:id};
 try{return await rpc("fairfield_log_v2",{...args,activity_title:a.title});}catch(e){if(!/fairfield_log_v2/.test(e.message)||!/schema cache|could not find/i.test(e.message))throw e;if(a.title)throw new Error("Workout titles are not available until the database update finishes. Try again shortly.");return rpc("fairfield_log",args); }
}
export async function deleteActivity(id){if(!connected)return demoMutation(d=>d.activities=d.activities.filter(a=>!(a.id===id&&a.user_id===d.me)));return rpc("fairfield_delete_activity",{activity_id:id});}
export async function toggleReaction(id){if(!connected)return demoMutation(d=>{const a=d.activities.find(x=>x.id===id);if(!a)throw new Error("Activity not found.");a.reactions=a.reactions.includes(d.me)?a.reactions.filter(x=>x!==d.me):[...a.reactions,d.me];});return rpc("fairfield_react",{activity_id:id});}

export function strava(action,week){if(!connected)return Promise.resolve({connected:false,runs:[],week});return request("/functions/v1/fairfield-strava",{action,week},true);}


export const dailyStatus=week=>rpc("fairfield_daily_status",{p_week:week});
export const reminderPreferences=()=>rpc("fairfield_reminder_preferences",{});
export const saveReminders=p=>rpc("fairfield_save_reminders",{p_enabled:p.enabled,p_minute:p.reminder_minute,p_quiet_start:p.quiet_start,p_quiet_end:p.quiet_end,p_daily:p.daily,p_weekly:p.weekly,p_celebrations:p.celebrations});
export const pushRequest=(action,args={})=>request("/functions/v1/fairfield-strava",{action,...args},true);
