export const RACE_DATE = "2027-06-06";
export const PALETTE = ["#415d30","#305c64","#68523f","#575178","#445568","#76524d"];
export const localDate = (d=new Date()) => [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
export const parseDate = str => {const [y,m,d]=str.split("-").map(Number);return new Date(y,m-1,d,12);};
export const moveDate=(str,n)=>{const d=parseDate(str);d.setDate(d.getDate()+n);return localDate(d)};
export const weekStart=(str=localDate())=>{const d=parseDate(str);return moveDate(str,-((d.getDay()+6)%7))};
export const weekEnd=str=>moveDate(str,6);
export const dayDiff=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/86400000);
export const daysUntilRace=(today=localDate())=>Math.max(0,dayDiff(today,RACE_DATE));
export const shortDate=(date,options={month:"short",day:"numeric"})=>parseDate(date).toLocaleDateString("en-US",options);
export const weekLabel=w=>shortDate(w)+" – "+shortDate(weekEnd(w));
export const numberFmt=n=>Number(n??0).toLocaleString("en-US",{maximumFractionDigits:2});
export const percent=(actual,goal)=>goal>0?Math.min(100,Math.floor(actual/goal*100)):null;
export const initials=name=>String(name||"Runner").trim().split(/\s+/).slice(0,2).map(s=>s[0]?.toUpperCase()).join("")||"R";
export function getProgress(snapshot,userId,week){
 const target=snapshot.goals.find(g=>g.user_id===userId&&g.week_start===week);
 const acts=snapshot.activities.filter(a=>a.user_id===userId&&a.activity_date>=week&&a.activity_date<=weekEnd(week));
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
export function validateActivity({kind,miles,activity_date,note},today=localDate()){
 const n=Number(miles||0);if(!["run","lift","rest"].includes(kind))throw new Error("Choose an activity.");
 if(kind==="run"&&(!Number.isFinite(n)||n<=0||n>150))throw new Error("Enter a valid positive mileage.");
 if(!/^\d{4}-\d{2}-\d{2}$/.test(activity_date)||Number.isNaN(parseDate(activity_date).getTime())||localDate(parseDate(activity_date))!==activity_date||activity_date>today)throw new Error("Choose a valid date, no later than today.");
 return {kind,miles:kind==="run"?Math.round(n*100)/100:0,activity_date,note:String(note||"").trim().slice(0,180)};
}
