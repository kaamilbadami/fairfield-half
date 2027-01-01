export const RACE_DATE = "2027-06-06";
export const PALETTE = ["#415d30","#305c64","#68523f","#575178","#445568","#76524d"];
export const localDate = (d=new Date()) => {
 const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d);
 return ["year","month","day"].map(k=>p.find(x=>x.type===k).value).join("-");
};
export const parseDate = str => {const [y,m,d]=str.split("-").map(Number);return new Date(Date.UTC(y,m-1,d,12));};
export const moveDate=(str,n)=>{const d=parseDate(str);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
export const weekStart=(str=localDate())=>{const d=parseDate(str);return moveDate(str,-((d.getUTCDay()+6)%7))};
export const weekEnd=str=>moveDate(str,6);
export const dayDiff=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/86400000);
export const daysUntilRace=(today=localDate())=>Math.max(0,dayDiff(today,RACE_DATE));
export const shortDate=(date,options={month:"short",day:"numeric"})=>parseDate(date).toLocaleDateString("en-US",{...options,timeZone:"America/New_York"});
export const weekLabel=w=>shortDate(w)+" – "+shortDate(weekEnd(w));
export const accountStart=(snapshot,userId)=>snapshot?.members?.find(m=>m.user_id===userId)?.start_date||null;
export const firstTrackingWeek=start=>start?weekStart(start):null;
export const trackingDays=(week,start)=>Array.from({length:7},(_,i)=>({date:moveDate(week,i),weekday:i})).filter(d=>!start||d.date>=start);
export const trackingWeekLabel=(week,start)=>start&&start>week&&start<=weekEnd(week)?shortDate(start)+" – "+shortDate(weekEnd(week)):weekLabel(week);
export const numberFmt=n=>Number(n??0).toLocaleString("en-US",{maximumFractionDigits:2});
export const percent=(actual,goal)=>goal>0?Math.min(100,Math.floor(actual/goal*100)):null;
export const initials=name=>String(name||"Runner").trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join("")||"R";
export function getProgress(snapshot,userId,week){
 const start=accountStart(snapshot,userId);
 const target=(!start||week>=weekStart(start))?snapshot.goals.find(g=>g.user_id===userId&&g.week_start===week):undefined;
 const acts=snapshot.activities.filter(a=>a.user_id===userId&&a.activity_date>=week&&a.activity_date<=weekEnd(week)&&(!start||a.activity_date>=start));
 const miles=Math.round(acts.reduce((n,a)=>n+(a.kind==="run"?Number(a.miles):0),0)*100)/100;
 const lifts=acts.filter(a=>a.kind==="lift").length;
 const runGoal=target?Number(target.run_miles):null,liftGoal=target?Number(target.lift_sessions):null;
 const rp=percent(miles,runGoal),lp=percent(lifts,liftGoal);
 const active=[rp,lp].filter(v=>v!==null);
 return {target,acts,miles,lifts,runGoal,liftGoal,rp,lp,score:active.length?Math.floor(active.reduce((a,b)=>a+b,0)/active.length):null,complete:active.length>0&&active.every(v=>v===100)};
}
export const cleanName=v=>String(v||"").trim().slice(0,40);
export function validateGoal(miles,lifts){
 const m=Number(miles), l=Number(lifts);
 if(!Number.isFinite(m)||m<0||m>300||!Number.isInteger(l)||l<0||l>21)throw new Error("Enter a valid nonnegative mileage and lift-session target.");
 return {run_miles:Math.round(m*100)/100,lift_sessions:l};
}
export function validateActivity({kind,miles,activity_date,note,title},today=localDate(),start=null){
 const n=Number(miles||0);if(!["run","lift","rest"].includes(kind))throw new Error("Choose an activity.");
 if(kind==="run"&&(!Number.isFinite(n)||n<=0||n>150))throw new Error("Enter a valid positive mileage.");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(activity_date)||Number.isNaN(parseDate(activity_date).getTime())||parseDate(activity_date).toISOString().slice(0,10)!==activity_date||activity_date>today)throw new Error("Choose a valid date, no later than today.");
 if(start&&activity_date<start)throw new Error("Choose a date on or after your account start date.");
 return {kind,miles:kind==="run"?Math.round(n*100)/100:0,activity_date,note:String(note||"").trim().slice(0,180),title:kind==="lift"?String(title||"").trim().slice(0,60):""};
}

 // Strava data stays in a separate owner-only view, never the shared group snapshot.
export function getPersonalProgress(snapshot,userId,week,privateSync){
 if(userId!==snapshot.me||!privateSync?.connected)return getProgress(snapshot,userId,week);
 const ready=privateSync.week===week&&privateSync.ready;
 const privateRuns=ready?(privateSync.runs||[]).filter(a=>a.source==="strava"&&a.kind==="run").map(a=>({...a,user_id:userId})):[];
 const own={...snapshot,activities:[...snapshot.activities.filter(a=>a.user_id!==userId||a.kind!=="run"),...privateRuns]};
 return {...getProgress(own,userId,week),strava:true,stravaReady:!!ready};
}


// Demo mode has no real Strava account. Production requires an owner-verified
// connection, then one initial weekly goal; existing goals remain valid.
export function onboardingStage(snapshot,privateSync,owner,enabled=true){
 if(!enabled||!snapshot?.crew)return "ready";
 if(owner!==snapshot.me||typeof privateSync?.connected!=="boolean")return "checking";
 if(!privateSync.connected)return "connect";
 return snapshot.goals.some(g=>g.user_id===snapshot.me)?"ready":"goals";
}
export function validateManualCheckIn(activity){
 if(!["lift","rest"].includes(activity.kind))throw new Error("Add runs in Strava. They sync automatically.");
 return activity;
}

