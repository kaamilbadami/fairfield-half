// Pure helpers are shared with the Node tests. No secrets or user data in logs.
export function easternClock(now=new Date()){
 const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",hour:"2-digit",minute:"2-digit",weekday:"short",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
 const g=k=>p.find(x=>x.type===k)?.value;
 return {date:g("year")+"-"+g("month")+"-"+g("day"),minute:Number(g("hour"))*60+Number(g("minute")),weekday:g("weekday")};
}
export function inQuiet(minute,start,end){
 return start===end?false:start<end?minute>=start&&minute<end:minute>=start||minute<end;
}
export function reminderWindow(p,clock){
 return !!p?.enabled&&clock.minute>=p.reminder_minute&&clock.minute<p.reminder_minute+60&&!inQuiet(clock.minute,p.quiet_start,p.quiet_end);
}
export function validSubscription(s){
 try{
  const u=new URL(s.endpoint);
  // Restrict outbound destinations to known browser-operated Web Push gateways.
  const h=u.hostname;
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.hash||s.endpoint.length>2048||
   !(h==="web.push.apple.com"||h.endsWith(".push.apple.com")||h==="fcm.googleapis.com"||h==="updates.push.services.mozilla.com"||h==="push.services.mozilla.com"))return false;
  return /^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh||"")&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth||"");
 }catch{return false;}
}
export function reminderCandidates(p,clock,current,previous){
 if(!reminderWindow(p,clock)||!current?.covered)return [];
 const today=current.days.find(d=>d.date===clock.date)?.status;
 if(!today||today==="pending-sync"||today==="upcoming")return [];
 // No exercise pressure: lift, run and explicitly confirmed rest all qualify.
 if(p.daily&&today==="due")return [{kind:"daily",week:current.week,title:"Check in today",body:"No check-in yet. Log a lift, confirm a rest day, or sync your run.",target:current.week}];
 const candidates=[];
 if(p.weekly&&["Mon","Tue","Wed"].includes(clock.weekday)&&previous?.covered&&previous.days.length){
  const n=previous.days.filter(d=>d.status==="completed").length;
  candidates.push({kind:"summary",week:previous.week,title:"Your weekly training summary",body:n+" of "+previous.days.length+" days checked in · "+previous.lifts+" lifts. Open to review your week.",target:previous.week});
 }
 const run=Number(current.runGoal),lift=Number(current.liftGoal);
 const hasGoal=run>0||lift>0,met=hasGoal&&(run<=0||current.miles>=run)&&(lift<=0||current.lifts>=lift);
 if(p.celebrations&&met&&["Wed","Thu","Fri","Sat","Sun"].includes(clock.weekday))
  candidates.push({kind:"goal",week:current.week,title:"Weekly goals met",body:"Nice work — you've hit your training targets. Keep recovery in the plan.",target:current.week});
 if(p.weekly&&hasGoal&&!met&&["Thu","Fri","Sat"].includes(clock.weekday)){
  const open=[run>0&&current.miles<run?"running":null,lift>0&&current.lifts<lift?"lifting":null].filter(Boolean).join(" and ");
  candidates.push({kind:"progress",week:current.week,title:"Weekly goal check",body:"Your "+open+" goal is still open. Adjust your targets if your plan has changed.",target:current.week});
 }
 return candidates;
}
export async function deliverPush(device,payload){
 const publicKey=Deno.env.get("VAPID_PUBLIC_KEY"),privateKey=Deno.env.get("VAPID_PRIVATE_KEY"),subject=Deno.env.get("VAPID_SUBJECT");
 if(!publicKey||!privateKey||!subject)throw new Error("Push not configured");
 const sub={endpoint:device.endpoint,keys:{p256dh:device.p256dh,auth:device.auth_key}};
 if(!validSubscription(sub))throw new Error("Invalid push subscription");
 const {default:webpush}=await import("npm:web-push@3.6.7");
 await webpush.sendNotification(sub,JSON.stringify(payload),{vapidDetails:{subject,publicKey,privateKey},TTL:1800,urgency:"normal",timeout:10000});
}
export async function sendReminder({uid,rest,rpc,query,eq,clock,current,previous,prefs}){
 if(!reminderWindow(prefs,clock))return false;
 const publicKey=Deno.env.get("VAPID_PUBLIC_KEY"),privateKey=Deno.env.get("VAPID_PRIVATE_KEY"),subject=Deno.env.get("VAPID_SUBJECT");
 if(!publicKey||!privateKey||!subject)return false;
 const devices=await rest(query("ff_push_subscriptions",{user_id:eq(uid),select:"id,endpoint,p256dh,auth_key"}));
 if(!devices?.length)return false;
 const candidates=reminderCandidates(prefs,clock,current,previous);
 if(!candidates.length)return false;
 for(const c of candidates){
  if(!await rpc("ff_push_claim",{p_user:uid,p_day:clock.date,p_kind:c.kind,p_week:c.week}))continue;
  // Claim before sending: preventing duplicate notifications takes precedence
  // over retrying ambiguous network failures. Each registered device gets one.
  await Promise.allSettled(devices.map(async d=>{
   try{
    await deliverPush(d,{title:c.title,body:c.body,week:c.target,tag:"ff-"+clock.date});
   }catch(e){
    if([404,410].includes(e?.statusCode))await rest(query("ff_push_subscriptions",{id:eq(d.id),user_id:eq(uid)}),"DELETE").catch(()=>{});
   }
  }));
  return true;
 }
 return false;
}
