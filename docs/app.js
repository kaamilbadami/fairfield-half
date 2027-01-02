import * as push from "./push.js";
import * as db from "./backend.js";
import {release,fetchRelease,compareRelease,databaseStatus} from "./updates.js";
import {localDate,moveDate,weekStart,weekEnd,weekLabel,shortDate,daysUntilRace,getProgress,numberFmt,initials,PALETTE,accountStart,firstTrackingWeek,trackingDays,trackingWeekLabel,validateActivity,getPersonalProgress,onboardingStage,validateManualCheckIn} from "./model.js";
const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,x=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[x]);
const icons={
 home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
 users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M16 3.1a4 4 0 0 1 0 7.8M22 21v-2a4 4 0 0 0-3-3.9"/><circle cx="9" cy="7" r="4"/>',
 activity:'<path d="M3 12h4l3-9 4 18 3-9h4"/>',
 settings:'<circle cx="12" cy="12" r="3"/><path d="M4.6 9.1 3 7l2-3 2.6 1a9 9 0 0 1 2-.9L10 1h4l.4 3.1a9 9 0 0 1 2 .9L19 4l2 3-1.6 2.1a9 9 0 0 1 0 5.8L21 17l-2 3-2.6-1a9 9 0 0 1-2 .9L14 23h-4l-.4-3.1a9 9 0 0 1-2-.9L5 20l-2-3 1.6-2.1a9 9 0 0 1 0-5.8z"/>',
 plus:'<path d="M12 5v14M5 12h14"/>', run:'<circle cx="16" cy="4" r="2"/><path d="m5 12 4-5 4 1 4 4h4M11 9l-2 6 5 3 2 4M9 15l-4 5H2"/>',
 lift:'<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>',
 rest:'<path d="M20.9 13.4A9 9 0 1 1 10.6 3.1a7 7 0 0 0 10.3 10.3Z"/>',
 check:'<path d="m5 12 4 4L19 6"/>',left:'<path d="m15 18-6-6 6-6"/>',right:'<path d="m9 18 6-6-6-6"/>',
 x:'<path d="m6 6 12 12M18 6 6 18"/>',
 edit:'<path d="m14 5 5 5M3 21l5-1L21 7l-5-5L3 15v6z"/>',
 flag:'<path d="M5 22V3m0 2c5-5 9 4 15 0v12c-6 4-10-5-15 0"/>',
 copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
 refresh:'<path d="M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6M4 13a8 8 0 0 0 14 5l3-3m0 6v-6h-6"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(icons[k]||icons.activity)+'</svg>';
document.querySelectorAll("[data-icon]").forEach(e=>e.innerHTML=icon(e.dataset.icon));
let snapshot=null,view="home",selectedWeek=weekStart(),authMode="signin",busy=false,toastTimer,modalKind="lift",modalId=null;
const RELOAD_KEY="fairfield-app-reload-v1";
try{
 const saved=JSON.parse(sessionStorage.getItem(RELOAD_KEY)||"null");
 if(saved?.restore){
  if(["home","crew","activity","settings"].includes(saved.view))view=saved.view;
  if(/^\d{4}-\d{2}-\d{2}$/.test(saved.week||"")&&weekStart(saved.week)===saved.week)selectedWeek=saved.week;
  sessionStorage.setItem(RELOAD_KEY,JSON.stringify({...saved,restore:false}));
 }
}catch{}
let dailyData=null,prefs=null,prefsOwner=null,prefsError="",deviceSubscribed=false,notificationBusy=false,dailyGeneration=0;
let personalSync=null,stravaBusy=false,stravaError="",syncOwner=null,stravaGeneration=0;
const nowWeek=()=>weekStart();
const stage=()=>{
 const base=onboardingStage(snapshot,personalSync,syncOwner,db.connected);
 return base==="ready"&&db.connected&&prefsOwner===snapshot?.me&&prefs&&!prefs.configured?"notifications":base;
};
async function refreshDaily(){
 if(!db.connected||!snapshot?.crew)return;
 const owner=snapshot.me,week=selectedWeek,generation=++dailyGeneration;
 try{const result=await db.dailyStatus(week);if(snapshot?.me===owner&&selectedWeek===week&&generation===dailyGeneration)dailyData=result;}
 catch{if(generation===dailyGeneration)dailyData=null;}
 if(generation===dailyGeneration)renderPrivateIfSafe();
}
async function refreshPreferences(){
 if(!db.connected||!snapshot?.crew||notificationBusy)return;
 const owner=snapshot.me;
 try{
  const result=await db.reminderPreferences(),sub=await push.currentSubscription();
  if(snapshot?.me!==owner)return;
  prefsOwner=owner;prefs=result;deviceSubscribed=!!sub;prefsError="";
 }catch{if(snapshot?.me===owner){prefsError="Reminders are not available yet. Check for a database update.";}}
 renderPrivateIfSafe();
}
function prefTime(n){return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function toMinute(v){const [h,m]=String(v).split(":").map(Number);return h*60+m;}
async function changeNotifications(action){
 if(notificationBusy||busy||!prefs||!snapshot?.crew)return;
 const owner=snapshot.me;notificationBusy=true;
 try{
  if(action==="enable"){
   // Permission is requested synchronously in the originating click handler.
   await push.enablePush();
   if(snapshot?.me!==owner)return;
   prefs=await db.saveReminders({...prefs,enabled:true});deviceSubscribed=true;
  }else if(action==="disable"||action==="skip"){
   prefs=await db.saveReminders({...prefs,enabled:false});
   if(action==="disable"){await push.disableDevice();deviceSubscribed=false;}
  }else if(action==="test"){
   await push.testPush();toast("Test accepted by push service. Check your notifications.");return;
  }else if(action==="remove"){
   await push.disableDevice();deviceSubscribed=false;
  }
  toast(action==="enable"?"Notifications enabled":action==="skip"?"You can enable reminders in Settings":"Notifications updated");
 }catch(e){toast(e.message,true);}
 finally{notificationBusy=false;renderPrivateIfSafe();}
}
function notificationSettings(){
 if(!db.connected)return "";
 if(!prefs)return '<section class="card stack"><h2>Notifications</h2><p class="hint">'+esc(prefsError||"Loading reminder settings…")+'</p>'+button("Retry","notification-retry","button compact ghost")+'</section>';
 const denied=push.pushSupported()&&Notification.permission==="denied";
 return '<section class="card stack"><h2>Notifications</h2><p class="hint">'+(prefs.enabled?"Reminders enabled for your account.":"Reminders off.")+' '+(deviceSubscribed?"This device is registered.":"This device is not registered.")+'</p>'+
 (denied?'<p class="hint">Permission is blocked. Open iPhone Settings → Notifications → Fairfield Half to change it.</p>':!push.pushSupported()?'<p class="hint">On iPhone, install the app using Safari → Share → Add to Home Screen and open it from there (iOS 16.4+).</p>':"")+
 '<p class="hint">Reminder time: '+esc(prefTime(prefs.reminder_minute))+' Eastern · Quiet hours: '+esc(prefTime(prefs.quiet_start))+'–'+esc(prefTime(prefs.quiet_end))+'</p>'+
 '<div class="row wrap">'+button("Enable on this device","notification-enable","button compact primary")+(deviceSubscribed?button("Remove this device","notification-remove","button compact ghost")+(prefs.enabled?button("Send test notification","notification-test","button compact ghost"):""):"")+(prefs.enabled?button("Turn off all reminders","notification-disable","button compact ghost"):"")+button("Edit preferences","notification-edit","button compact ghost")+'</div></section>';
}
function openReminderPreferences(){
 if(!prefs)return;
 const checkbox=(key,label)=>'<label><input type="checkbox" name="'+key+'" '+(prefs[key]?"checked":"")+'> '+label+'</label>';
 dialog("Reminder preferences",'<form class="form" id="notification-form"><p class="hint">All times are Eastern. Reminders run in 30-minute intervals; at most one notification a day. Equal quiet-hour times mean no quiet hours.</p><label>Reminder time<input type="time" name="minute" step="1800" required value="'+prefTime(prefs.reminder_minute)+'"></label><label>Quiet hours start<input type="time" name="quiet_start" step="1800" required value="'+prefTime(prefs.quiet_start)+'"></label><label>Quiet hours end<input type="time" name="quiet_end" step="1800" required value="'+prefTime(prefs.quiet_end)+'"></label>'+checkbox("daily","Incomplete daily check-in")+checkbox("weekly","Weekly progress and summary")+checkbox("celebrations","Goal completion")+'<div class="error" id="form-error"></div><button type="submit" class="button primary">Save preferences</button></form>');
}
const ownProgress=()=>getPersonalProgress(snapshot,snapshot.me,selectedWeek,personalSync);
function clearPrivateSync(){dailyData=null;prefs=null;prefsOwner=null;prefsError="";deviceSubscribed=false;dailyGeneration++;personalSync=null;syncOwner=null;stravaError="";stravaGeneration++;stravaBusy=false;}
function renderPrivateIfSafe(){if(snapshot?.crew&&!busy&&!notificationBusy&&!$("#dialog").open)render();}
async function refreshStrava(force=false){
 if(!db.connected||!snapshot?.crew||stravaBusy||busy)return;
 const owner=snapshot.me,week=selectedWeek,generation=++stravaGeneration;
 if(syncOwner!==owner){personalSync=null;syncOwner=owner;}
 stravaBusy=true;stravaError="";
 try{
  let result=await db.strava("status",week);
  if(generation!==stravaGeneration||snapshot?.me!==owner)return;
  personalSync={...result,ready:!result.connected||week>nowWeek()||(week===nowWeek()&&!!result.lastSync)};
  if(result.connected&&result.webhookReady&&week<=nowWeek()&&(force||week<nowWeek()||!result.lastSync||Date.now()-Date.parse(result.lastSync)>35*60000)){
   result=await db.strava("sync",week);
   if(generation!==stravaGeneration||snapshot?.me!==owner)return;
   personalSync={...result,ready:result.synced===true||week===nowWeek()&&!!result.lastSync};
  }
 }catch(e){
  if(generation===stravaGeneration){
   stravaError=e.message;
   // A failed sync can mean authorization was revoked and the server removed
   // the connection. Recheck status rather than keeping a stale connected flag.
   try{const current=await db.strava("status",week);if(generation===stravaGeneration&&snapshot?.me===owner)personalSync={...current,ready:current.connected&&week===nowWeek()&&!!current.lastSync};}catch{}
  }
 }
 finally{
  if(generation===stravaGeneration){stravaBusy=false;if(personalSync?.connected===false&&$("#dialog").open)closeDialog();renderPrivateIfSafe();if(snapshot?.me===owner&&selectedWeek!==week)refreshStrava();else refreshDaily();}
 }
}
async function stravaAction(action){
 if(stravaBusy||busy||!snapshot?.crew)return;
 const owner=snapshot.me,week=selectedWeek,generation=++stravaGeneration;stravaBusy=true;stravaError="";syncOwner=owner;renderPrivateIfSafe();
 try{
  if(action==="begin"){
   const data=await db.strava("begin",week),url=new URL(data.url);
   if(generation!==stravaGeneration||snapshot?.me!==owner)return;
   if(url.origin!=="https://www.strava.com"||url.pathname!=="/oauth/authorize")throw new Error("Invalid authorization URL");
   location.assign(url.href);return;
  }
  const data=await db.strava(action,week);
  if(generation!==stravaGeneration||snapshot?.me!==owner)return;
  personalSync={...data,ready:!data.connected||week===nowWeek()&&!!data.lastSync||data.synced===true};
  if(action==="disconnect"){view="home";toast("Strava disconnected. Reconnect to continue.");}
  else toast("Strava updated");
 }catch(e){if(generation===stravaGeneration){stravaError=e.message;toast(e.message,true);}}
 finally{if(generation===stravaGeneration){stravaBusy=false;renderPrivateIfSafe();if(snapshot?.me===owner&&selectedWeek!==week)refreshStrava();else refreshDaily();}}
}
function stravaSettings(){
 if(!db.connected)return "";
 const connected=personalSync?.connected,last=personalSync?.lastSync,ready=personalSync?.webhookReady;
 const detail=connected?(last?"Last synced "+new Date(last).toLocaleString("en-US",{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"Waiting for first sync"):"Connect once to automatically track runs, including manual Strava entries.";
 return '<section class="card stack"><div class="row between"><h2>Strava</h2><span class="pill'+(connected?"":" pending")+'">'+(stravaBusy?"Checking…":connected?"Connected":personalSync?"Not connected":"Not verified")+'</span></div><p class="hint">'+esc(detail)+'</p><p class="hint">Only you can see imported runs and synced mileage. Read-only access; no routes or heart rate stored. Disconnect to delete imported data.</p>'+(stravaError?'<p class="hint">'+esc(stravaError)+'</p>':"")+
 (connected?'<div class="row wrap">'+(ready?button("Sync now","strava-sync","button compact ghost"):personalSync.canSetup?button("Finish sync setup","strava-setup","button compact primary"):"")+button("Disconnect","strava-disconnect","button compact danger")+'</div>'+(!ready?'<p class="hint">Background syncing is not ready yet.</p>':""):stravaBusy?'<button class="button primary" disabled>Checking…</button>':stage()==="checking"?button("Try again","strava-retry","button primary"):button("Connect Strava","strava-connect","button primary"))+
 '<a class="small" href="./privacy.html">Data & privacy</a> <a class="small" href="https://www.strava.com/settings/apps" target="_blank" rel="noopener">Manage Strava permissions</a></section>';
}
function stravaPersonalLog(){
 if(!personalSync?.connected)return "";
 const ready=personalSync.week===selectedWeek&&personalSync.ready;
 const runs=ready?personalSync.runs||[]:[];
 return '<section class="card stack"><div class="section-head"><h2>Synced runs</h2>'+dateSelector()+'</div><p class="hint">Only visible to you.</p>'+(ready?(runs.length?runs.map(r=>'<div class="history-item"><div class="history-symbol run">'+icon("run")+'</div><div class="spacer"><strong>'+numberFmt(r.miles)+' mi</strong><p class="small muted">'+esc(shortDate(r.activity_date))+' · Strava</p></div></div>').join(""):empty("No synced runs this week.")):empty("Waiting for sync."))+'</section>';
}
const myStart=()=>accountStart(snapshot,snapshot?.me);
const firstWeek=()=>firstTrackingWeek(myStart());
const displayWeek=()=>trackingWeekLabel(selectedWeek,myStart());
const canGoBack=()=>!firstWeek()||selectedWeek>firstWeek();
const me=()=>snapshot?.members?.find(m=>m.user_id===snapshot.me);
const installed=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;
const member=id=>snapshot.members.find(m=>m.user_id===id)||{name:"Former member"};
const avatar=id=>{const i=Math.max(0,snapshot.members.findIndex(m=>m.user_id===id));return '<span class="avatar" style="--av:'+PALETTE[i%PALETTE.length]+'">'+esc(initials(member(id).name))+'</span>'};
function toast(message,error=false){const el=$("#toast");el.textContent=message;el.className="toast"+(error?" error-toast":"");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.add("hidden"),3500);}
function notice(text){const n=$("#notice");n.textContent=text||"";n.classList.toggle("hidden",!text);}
const actText=a=>a.kind==="run"?"Ran "+numberFmt(a.miles)+" mi":a.kind==="lift"?(a.title?"Lift · "+a.title:"Lifted"):"Rest day";
const sortedActs=()=>snapshot.activities.filter(a=>!accountStart(snapshot,a.user_id)||a.activity_date>=accountStart(snapshot,a.user_id)).sort((a,b)=>b.activity_date.localeCompare(a.activity_date)||b.created_at.localeCompare(a.created_at));
const empty=t=>'<div class="empty">'+esc(t)+'</div>';
const button=(label,action,style="button",ic="")=>'<button type="button" class="'+style+'" data-action="'+action+'">'+(ic?icon(ic):"")+esc(label)+'</button>';
function progressBar(p,accent){return '<div class="progress" style="--accent:'+accent+'"><span style="--pct:'+Math.max(0,Math.min(100,p||0))+'%"></span></div>'}
function dateSelector(){return '<div class="date-switch"><button class="icon-button" data-action="prev-week" aria-label="Previous week"'+(canGoBack()?"":" disabled")+'>'+icon("left")+'</button><strong>'+esc(displayWeek())+'</strong><button class="icon-button" data-action="next-week" aria-label="Next week">'+icon("right")+'</button></div>'}
function stat(kind,p){
 const run=kind==="run",value=run?p.miles:p.lifts,goal=run?p.runGoal:p.liftGoal,pct=run?p.rp:p.lp,accent=run?"var(--lime)":"var(--cyan)";
 if(run&&p.strava&&!p.stravaReady)return '<section class="card stat"><div class="stat-name">'+icon(kind)+'Running</div><div class="stat-value">—</div><p class="hint">Waiting for Strava sync.</p></section>';
 const noTarget=goal===null?"Not set":goal===0?"No target":pct+"% of goal";
 const remain=goal>0?(value>=goal?"Goal met":numberFmt(goal-value)+(run?" mi":" lifts")+" left"):"";
 return '<section class="card stat" style="--accent:'+accent+'"><div class="stat-name">'+icon(kind)+(run?"Running":"Lifting")+'</div><div class="stat-value">'+numberFmt(value)+' <small>'+(goal===null?(run?"mi":"sessions"):"/ "+numberFmt(goal)+(run?" mi":" lifts"))+'</small></div>'+progressBar(pct,accent)+'<div class="progress-meta"><span>'+esc(noTarget)+'</span><strong>'+esc(remain)+'</strong></div>'+(run&&p.strava?'<p class="hint">Strava · only visible to you</p>':"")+'</section>';
}
function dayStatus(d,p){
 if(db.connected&&dailyData?.week===selectedWeek){
  const status=dailyData.days.find(x=>x.date===d)?.status;
  if(status)return status;
 }
 if(d>localDate())return "upcoming";
 if(p.acts.some(a=>a.activity_date===d&&["lift","rest"].includes(a.kind)))return "completed";
 return !db.connected?(p.acts.some(a=>a.activity_date===d)?"completed":d===localDate()?"due":"missed"):"pending-sync";
}
function weekStrip(p){
 const days=trackingDays(selectedWeek,myStart()),labels={completed:"Completed",missed:"Missed","pending-sync":"Pending sync",upcoming:"Upcoming",due:"Check-in due"};
 return '<div class="week-strip" style="grid-template-columns:repeat('+Math.max(1,days.length)+',1fr)">'+days.map(({date:d,weekday:i})=>{
  const status=dayStatus(d,p),rest=p.acts.some(a=>a.activity_date===d&&a.kind==="rest")&&!p.acts.some(a=>a.activity_date===d&&a.kind!=="rest");
  return '<div class="week-day'+(d===localDate()?" today":"")+'"><span>'+["M","T","W","T","F","S","S"][i]+" "+parseInt(d.slice(-2),10)+'</span><span class="day-icon '+(status==="completed"?(rest?"rest":"done"):status==="missed"?"missed":status==="pending-sync"?"pending-sync":"")+'" aria-label="'+esc(shortDate(d)+" · "+labels[status])+'" title="'+esc(shortDate(d)+" · "+labels[status])+'">'+(status==="completed"?icon(rest?"rest":"check"):status==="missed"?icon("x"):status==="pending-sync"?"…":status==="due"?"○":"–")+'</span></div>';
 }).join("")+'</div><p class="hint">✓ Done · × Missed · … Syncing · ○ Due · – Upcoming</p><details class="hint"><summary>ⓘ About check-ins</summary><p>A run, lift or confirmed rest day counts. Days use Eastern time. Missed days are confirmed after the sync grace period.</p></details>';
}
function memberRow(m){
 const p=getProgress(snapshot,m.user_id,selectedWeek),mine=m.user_id===snapshot.me;
 const line=(label,val,goal,pct,accent)=>'<div class="member-line"><span>'+label+'</span>'+progressBar(pct,accent)+'<strong>'+numberFmt(val)+(goal===null?" · no goal":" / "+numberFmt(goal))+'</strong></div>';
 const notStarted=m.start_date&&m.start_date>weekEnd(selectedWeek);
 const chip=notStarted?"Not started":p.liftGoal>0&&p.lifts>=p.liftGoal?"Lift goal met":p.liftGoal>0?"Lift goal": "No lift target";
 return '<div class="crew-member"><div class="row">'+avatar(m.user_id)+'<div class="spacer member-name">'+esc(m.name)+(mine?"<small>You</small>":"")+'</div><span class="pill'+(p.liftGoal>0&&p.lifts>=p.liftGoal?"":" pending")+'">'+chip+'</span></div><div class="member-lines">'+line("Lifts",p.lifts,p.liftGoal,p.lp,"var(--cyan)")+'</div></div>';
}
function feedItem(a){
 return '<article class="feed-item">'+avatar(a.user_id)+'<div class="feed-text"><strong>'+esc(member(a.user_id).name)+' · '+esc(actText(a))+'</strong>'+(a.note?'<p>'+esc(a.note)+'</p>':"")+'<div class="feed-time">'+esc(shortDate(a.activity_date))+'</div></div></article>';
}
function crewCard(){return '<section class="card stack"><div class="section-head"><h2>Group check-ins</h2>'+button("View group","crew","button compact ghost")+'</div><p class="hint">Running progress is private. Lifting goals and shared check-ins appear here.</p><div class="crew-list">'+snapshot.members.map(memberRow).join("")+'</div></section>'}
function feedCard(n=5){const acts=sortedActs().slice(0,n);return '<section class="card stack"><div class="section-head"><h2>Recent check-ins</h2>'+button("All activity","activity","button compact ghost")+'</div><div class="feed-list">'+(acts.length?acts.map(feedItem).join(""):empty("No activity yet."))+'</div></section>'}
function home(){
 const p=ownProgress(),days=daysUntilRace();
 const current=selectedWeek===nowWeek(),status=dayStatus(localDate(),p),checked=current&&status==="completed",syncReady=status==="due";
 const daily=current?'<section class="card stack"><h2>'+ (checked?"Today’s check-in complete":syncReady?"Today’s check-in required":"Today’s check-in pending sync")+'</h2><p class="hint">'+(checked?"You have recorded training or rest today.":"Run with Strava, log a lift, or confirm a rest day.")+'</p>'+(!checked?button("Log lift / rest","log","button primary","plus"):"")+'</section>':"";
 return '<div class="section-head"><div><h1>Hi, '+esc(me()?.name||"there")+'</h1></div>'+button("Log lift / rest","log","button primary","plus")+'</div>'+
 daily+'<section class="hero"><div><div class="small-label">Race day</div><h2>Fairfield Half</h2><p>Sunday, June 6, 2027 · Fairfield, CT</p></div><div class="countdown"><strong>'+days+'</strong><span>Days to go</span></div></section>'+
 '<div class="section-head"><div><h2>Your week</h2><p class="sub">'+(selectedWeek===nowWeek()?"Current training week":"Selected training week")+'</p></div>'+dateSelector()+'</div>'+
 '<div class="stat-grid">'+stat("run",p)+stat("lift",p)+'</div>'+
 '<section class="card stack"><div class="section-head"><div><h2>Daily check-ins</h2></div>'+button(p.target?"Edit goals":"Set goals","goals","button compact ghost","edit")+'</div>'+weekStrip(p)+'</section>'+
 '<div class="dashboard-grid">'+crewCard()+feedCard()+'</div>';
}
function crew(){
 const count=snapshot.members.length;
 return '<div class="section-head"><div><h1>'+esc(snapshot.crew.name)+'</h1><p class="sub">'+count+' '+(count===1?"member":"members")+' · Each person sets their own goals</p></div>'+button("Invite","invite","button primary","users")+'</div>'+
 '<section class="card stack"><div class="section-head"><div><h2>Weekly lifting goals</h2><p class="sub">Running progress is private.</p></div>'+dateSelector()+'</div><div class="crew-list">'+snapshot.members.map(memberRow).join("")+'</div></section>'+
 feedCard(12);
}
function activity(){
 const all=sortedActs(),mine=all.filter(a=>a.user_id===snapshot.me);
 return '<div class="section-head"><div><h1>Activity</h1></div>'+button("Log lift / rest","log","button primary","plus")+'</div>'+
 stravaPersonalLog()+
 '<div class="section-head"><h2>Your check-ins</h2><span class="muted small">'+mine.length+' check-ins</span></div>'+
 '<div class="stack">'+(mine.length?mine.map(a=>'<article class="history-item"><div class="history-symbol '+esc(a.kind)+'">'+icon(a.kind)+'</div><div class="spacer"><strong>'+esc(actText(a))+'</strong><p class="muted small">'+esc(shortDate(a.activity_date,{weekday:"short",month:"short",day:"numeric"}))+(a.note?" · "+esc(a.note):"")+'</p></div><button class="icon-button" data-action="edit-activity" data-id="'+esc(a.id)+'" aria-label="'+(a.kind==="run"?"View saved run":"Edit activity")+'">'+icon("edit")+'</button></article>').join(""):empty("No activity logged yet."))+'</div>'+
 '<section class="card stack"><h2>Group activity</h2><div class="feed-list">'+(all.length?all.map(feedItem).join(""):empty("Your group has no activity yet."))+'</div></section>';
}
let updateState="checking",schemaState="unknown",latestRelease=release,updateCheck=null,schemaCheck=null,reloading=false;
const updateLabels={checking:"Checking…",current:"Up to date",available:"Update available",unknown:"Could not check"};
const schemaLabels={checking:"Checking…",ready:"Ready",pending:"Update pending",unknown:"Could not verify",demo:"Not connected"};
function renderUpdateStatus(){
 const banner=$("#update-banner");if(banner)banner.classList.toggle("hidden",updateState!=="available");
 const status=$("#app-update-status");if(status)status.textContent=updateLabels[updateState];
 const schema=$("#database-update-status");if(schema)schema.textContent=schemaLabels[schemaState];
 const refreshBtn=$("#refresh-app-button");if(refreshBtn)refreshBtn.classList.toggle("hidden",updateState!=="available");
 const checkBtn=$("#check-updates-button");if(checkBtn)checkBtn.disabled=!!updateCheck||!!schemaCheck;
}
async function checkUpdates(checkDatabase=false){
 if(!updateCheck){
  updateState=updateState==="available"?"available":"checking";
  updateCheck=(async()=>{try{latestRelease=await fetchRelease();updateState=compareRelease(latestRelease);}catch{if(updateState!=="available")updateState="unknown";}})().finally(()=>{updateCheck=null;renderUpdateStatus();});
 }
 renderUpdateStatus();await updateCheck;
 if(updateState==="available"&&await refreshApp(true))return;
 if(checkDatabase&&snapshot?.crew){
  if(!db.connected){schemaState="demo";renderUpdateStatus();return;}
  if(!schemaCheck){
   schemaState="checking";
   schemaCheck=(async()=>{try{schemaState=databaseStatus(await db.getSchemaVersion(),latestRelease.databaseVersion);}catch{schemaState="unknown";}})().finally(()=>{schemaCheck=null;renderUpdateStatus();});
  }
  renderUpdateStatus();await schemaCheck;
 }
}
function canRefreshApp(automatic){
 if(busy||stravaBusy||$("#dialog").open||document.hidden||!navigator.onLine)return false;
 if(automatic){
  if(!snapshot?.crew||document.activeElement?.matches("input,textarea,select,[contenteditable=true]"))return false;
  try{
   const prior=JSON.parse(sessionStorage.getItem(RELOAD_KEY)||"null");
   if(prior?.version===latestRelease.version&&Date.now()-prior.at<300000)return false;
  }catch{return false;}
 }
 return true;
}
async function refreshApp(automatic=false){
 if(reloading||!canRefreshApp(automatic))return false;
 reloading=true;
 try{const reg=await navigator.serviceWorker?.getRegistration();if(reg)await Promise.race([reg.update(),new Promise(resolve=>setTimeout(resolve,1500))]);}catch{}
 // A user may have opened a form while the worker was being checked.
 if(!canRefreshApp(automatic)){reloading=false;return false;}
 try{sessionStorage.setItem(RELOAD_KEY,JSON.stringify({version:latestRelease.version,at:Date.now(),restore:true,view,week:selectedWeek}));}
 catch{if(automatic){reloading=false;return false;}}
 window.location.reload();
 return true;
}
function updateSettings(){
 const stamp=new Date(release.version).toLocaleString("en-US",{month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
 return '<section class="card stack"><h2>App updates</h2><div class="row between"><span class="muted small">This version</span><strong class="small">'+esc(stamp)+'</strong></div><div class="row between"><span class="muted small">App status</span><strong class="small" id="app-update-status">'+updateLabels[updateState]+'</strong></div><div class="row between"><span class="muted small">Database status</span><strong class="small" id="database-update-status">'+schemaLabels[schemaState]+'</strong></div><div class="row wrap"><button class="button compact ghost" id="check-updates-button" data-action="check-updates">Check for updates</button><button class="button compact primary hidden" id="refresh-app-button" data-action="refresh-app">Refresh app</button></div></section>';
}
function settings(){
 const pending=stage()!=="ready";
 return '<div><h1>Settings</h1></div>'+(pending?'<section class="card stack"><p class="hint">Finish setup to use the training dashboard.</p>'+button("Continue setup","continue-setup","button primary")+'</section>':"")+
 '<section class="card stack"><h2>Profile</h2><div class="row">'+avatar(snapshot.me)+'<div class="spacer"><strong>'+esc(me()?.name)+'</strong><p class="muted small">'+esc(snapshot.crew.name)+'</p></div>'+button("Edit name","name","button compact ghost")+'</div></section>'+
 (pending?"":'<section class="card stack"><h2>Invite friends</h2><p class="hint">Only signed-in members who join with the invite code can see shared data.</p>'+button("Group invite","invite","button","copy")+'</section>')+
 '<section class="card stack"><h2>Install the app</h2>'+(installed()?'<p class="hint">You are using the home screen app.</p>':'<div class="install-instructions"><div><strong>iPhone:</strong> Open this link in Safari or Chrome, tap Share, then Add to Home Screen. If offered, enable Open as Web App.</div><div><strong>Android:</strong> Open in Chrome, tap the menu, then Install app or Add to Home screen.</div></div>')+'</section>'+
 stravaSettings()+notificationSettings()+updateSettings()+
 '<section class="card stack"><h2>'+(!db.connected?"Demo mode":"Account")+'</h2><p class="hint">'+(!db.connected?"Example data is saved on this device only. Group sharing is not enabled until the backend is connected.":"Training records are private to your group.")+'</p>'+(!db.connected?button("Reset demo","reset-demo","button danger"):button("Sign out","signout","button danger"))+'</section>';
}
function authPage(message=""){
 if(authMode==="confirm")return '<div class="auth-wrap"><section class="card form-card stack"><h1>Check your email</h1><p class="muted">We sent you a confirmation link. Open it to activate your account, then return to Fairfield Half and sign in.</p><p class="hint">Check your spam folder if you cannot find the email.</p>'+button("Continue to sign in","auth-signin","button primary")+'</section></div>';
 const signup=authMode==="signup";
 return '<div class="auth-wrap"><section class="card form-card stack"><div class="brand"><span class="mark">F<span>↗</span></span><div>FAIRFIELD HALF<span class="brand-sub">JUNE 6, 2027</span></div></div><h1>'+(signup?"Create account":"Sign in")+'</h1><p class="muted">Fairfield Half training group</p>'+(installed()?"":'<section class="card stack"><h2>Install Fairfield Half first</h2><p class="hint"><strong>iPhone:</strong> Open this link in Safari or Chrome, tap Share, then Add to Home Screen. If offered, enable Open as Web App. Open Fairfield Half from your Home Screen to create your account or sign in.</p><p class="hint">You can also continue in your browser.</p></section>')+'<div class="tabs"><button data-action="auth-signin" class="'+(!signup?"selected":"")+'">Sign in</button><button data-action="auth-signup" class="'+(signup?"selected":"")+'">Create account</button></div><form id="auth-form" class="form"><label>Email<input type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label><label>Password<input name="password" type="password" autocomplete="'+(signup?"new-password":"current-password")+'" required minlength="8" placeholder="At least 8 characters"></label><div class="error" id="form-error">'+esc(message)+'</div><button class="button primary" type="submit">'+(signup?"Create account":"Sign in")+'</button></form></section></div>';
}
function crewSetup(){
 const invite=new URLSearchParams(location.search).get("join")||"";
 return '<div class="auth-wrap"><section class="card form-card stack"><h1>Join Fairfield Half</h1><p class="muted">Enter your name and the invite code shared by your group.</p><form id="crew-form" class="form"><label>Your display name<input name="name" required maxlength="40" placeholder="First name"></label><label>Invite code<input name="code" required maxlength="32" value="'+esc(invite)+'" placeholder="Paste code"></label><div class="error" id="form-error"></div><button class="button primary" type="submit">Join group</button></form>'+button("Sign out","signout","button ghost")+'</section></div>';
}
function onboardingPage(step){
 if(step==="notifications")return '<div class="auth-wrap"><section class="card form-card stack"><h1>Daily reminders</h1><p class="hint">Get an evening nudge only if your check-in is missing, plus occasional weekly goal updates. Run, lift or rest — all count.</p><p class="hint">Reminders are optional. You can change the time or turn them off in Settings.</p>'+(!push.pushSupported()?'<p class="hint">On iPhone: Safari → Share → Add to Home Screen, then open Fairfield Half from your Home Screen.</p>':"")+button("Enable notifications","notification-enable","button primary")+button("Continue without notifications","notification-skip","button ghost")+button("Sign out","signout","button ghost")+'</section></div>';
 const needsGoals=step==="goals",checking=step==="checking";
 const title=needsGoals?"Set your weekly goals":checking?"Checking Strava":"Connect Strava";
 const content=needsGoals?'<p class="hint">Choose your own running and lifting targets for '+esc(trackingWeekLabel(nowWeek(),myStart()))+'. You can change them anytime.</p>'+button("Set goals","initial-goals","button primary"):
 checking?'<p class="hint">'+(stravaError?"Could not verify your connection. Try again.":"Checking your account…")+'</p>'+(stravaError?button("Try again","strava-retry","button primary"):""):
 '<p class="hint">Connect your Strava account to continue. Runs, including manual entries in Strava, will sync automatically. You can use a free Strava account.</p><p class="hint">Your synced runs and mileage are visible only to you. Fairfield Half requests read-only access.</p>'+(stravaBusy?'<button class="button primary" disabled>Connecting…</button>':button("Connect Strava","strava-connect","button primary"))+'<a class="small" href="./privacy.html">Data & privacy</a>';
 return '<div class="auth-wrap"><section class="card form-card stack"><h1>'+title+'</h1>'+content+(stravaError?'<p class="hint">'+esc(stravaError)+'</p>':"")+button("Settings","setup-settings","button ghost")+button("Sign out","signout","button ghost")+'</section></div>';
}
function render(){
 const logged=!!snapshot?.crew,step=stage(),gated=logged&&step!=="ready"&&view!=="settings";
 document.body.classList.toggle("anon",!logged||gated);
 $("#mobile-nav").classList.toggle("hidden",!logged||gated);
 if(!logged){notice("");$("#main").innerHTML=snapshot?crewSetup():authPage();return}
 if(firstWeek()&&selectedWeek<firstWeek())selectedWeek=firstWeek();
 if(gated){notice("");$("#main").innerHTML=onboardingPage(step);renderUpdateStatus();return;}
 $("#connection").textContent=db.connected?"":"Demo";$("#connection").classList.toggle("demo",!db.connected);$("#connection").classList.toggle("hidden",db.connected);
 $("#profile-button").textContent=initials(me()?.name);
 $("#page-label").textContent={home:"Overview",crew:"Group",activity:"Activity",settings:"Settings"}[view]||"Overview";
 document.querySelectorAll("[data-view]").forEach(b=>{b.classList.toggle("active",b.dataset.view===view);if(b.closest("nav"))b.setAttribute("aria-current",b.dataset.view===view?"page":"false")});
 notice(db.connected?"":"Demo mode — fictional example group. Changes are saved on this device only.");
 const page={home,crew,activity,settings}[view]||home;
 $("#main").innerHTML=page();renderUpdateStatus();
}
function setView(v){if(!snapshot?.crew)return;if(stage()!=="ready"&&v!=="settings"){view="home";render();return;}if(v==="log"){openLog();return}view=v;render();if(v==="settings"){checkUpdates(true);refreshStrava();refreshPreferences();}window.scrollTo({top:0,behavior:"instant"});document.querySelector(".main-shell")?.scrollTo({top:0,behavior:"instant"});}
function dialog(title,content){$("#dialog-content").innerHTML='<div class="section-head"><h2>'+esc(title)+'</h2><button class="icon-button" data-action="close" aria-label="Close">'+icon("x")+'</button></div>'+content;const d=$("#dialog");if(!d.open)d.showModal();}
function closeDialog(){if($("#dialog").open)$("#dialog").close();}
function openGoals(){
 if(!["goals","ready"].includes(stage()))return;
 const p=getProgress(snapshot,snapshot.me,selectedWeek),prev=getProgress(snapshot,snapshot.me,moveDate(selectedWeek,-7));
 dialog("Set weekly goals",'<form class="form" id="goal-form"><p class="hint">'+esc(displayWeek())+' · Choose targets for the displayed dates. Enter zero when you have no target for that activity.</p><div class="goal-inputs"><label>Running miles<input name="miles" type="number" min="0" max="300" step=".01" required value="'+esc(p.runGoal??"")+'" placeholder="Miles"></label><label>Lift sessions<input name="lifts" type="number" min="0" max="21" step="1" required value="'+esc(p.liftGoal??"")+'" placeholder="Sessions"></label></div>'+(prev.target?button("Copy last week's goals","copy-goals","button ghost"):"")+'<div class="error" id="form-error"></div><button type="submit" class="button primary">Save goals</button></form>');
}
function openLog(id=null){
 if(stage()!=="ready"){view="home";render();return;}
 const existing=id?snapshot.activities.find(a=>a.id===id&&a.user_id===snapshot.me):null;
 if(id&&!existing)return;modalId=id;
 if(existing?.kind==="run"){
  dialog("Saved run",'<p class="hint">'+esc(actText(existing))+' · '+esc(shortDate(existing.activity_date))+'</p>'+(existing.note?'<p>'+esc(existing.note)+'</p>':"")+'<p class="hint">This is a previously logged manual run. New runs are tracked through Strava.</p>'+button("Delete check-in","delete-confirm","button danger"));return;
 }
 modalKind=existing?.kind||"lift";
 const option=k=>'<button type="button" class="checkin-option'+(modalKind===k?" selected":"")+'" data-action="kind" data-kind="'+k+'">'+icon(k)+({lift:"Lift",rest:"Rest day"})[k]+'</button>';
 dialog(existing?"Edit activity":"Log lift or rest",'<form id="log-form" class="form">'+(!existing?'<p class="hint">Runs sync automatically from Strava, including manual entries there.</p>':"")+'<div class="checkin-options" style="grid-template-columns:repeat(2,1fr)">'+["lift","rest"].map(option).join("")+'</div><label id="lift-title-label" class="'+(modalKind!=="lift"?"hidden":"")+'">Workout title (optional)<input name="title" maxlength="60" value="'+esc(existing?.kind==="lift"?existing.title||"":"")+'" placeholder="Upper, lower, push, pull…"></label><label>Date<input type="date" name="date" value="'+esc(existing?.activity_date||localDate())+'" min="'+esc(myStart()||"")+'" max="'+localDate()+'" required></label><label>Note (optional)<textarea name="note" rows="2" maxlength="180" placeholder="How did it go?">'+esc(existing?.note||"")+'</textarea></label><div class="error" id="form-error"></div><button class="button primary" type="submit">'+(existing?"Save changes":"Save activity")+'</button>'+(existing?button("Delete check-in","delete-confirm","button danger"):"")+'</form>');
}
function openInvite(){
 const code=snapshot.crew.invite_code;
 if(!db.connected){dialog("Invite friends",'<p class="hint">This is a local demo. Once a Supabase backend is connected, your real group will receive a private invite code.</p>');return}
 dialog("Invite friends",'<p class="hint">Send this code to your friends. They can create an account, then join your group.</p><div class="invite-code">'+esc(code)+'</div>'+button("Copy invite link","copy-invite","button primary","copy")+button("Copy code only","copy-code","button ghost","copy"));
}
async function mutation(fn,success,close=true){
 if(busy)return;busy=true;const hadGroup=!!snapshot?.crew;try{snapshot=await fn();if(close)closeDialog();render();toast(success);}catch(e){const err=$("#form-error");if(err)err.textContent=e.message;else toast(e.message,true);}finally{busy=false;if(snapshot?.crew){refreshDaily();if(!hadGroup){view="home";render();refreshStrava();refreshPreferences();}}}
}
async function refresh(showToast=false){
 try{if(busy||notificationBusy)return;const result=await db.getSnapshot();if(snapshot?.me!==result?.me)clearPrivateSync();snapshot=result;render();if(snapshot?.crew){refreshStrava();refreshDaily();refreshPreferences();}if(showToast)toast("Group updated");}catch(e){if(snapshot)toast(e.message,true);else{document.body.classList.add("anon");$("#main").innerHTML='<section class="card form-card stack"><h1>Connection issue</h1><p class="hint">'+esc(e.message)+'</p>'+button("Try again","retry","button primary")+button("Sign out","signout","button ghost")+'</section>';}}
}
async function copyText(value){try{await navigator.clipboard.writeText(value);toast("Copied");}catch{dialog("Copy invite",'<p class="hint">Select and copy the text below.</p><input readonly value="'+esc(value)+'" style="width:100%;padding:12px">');}}
document.addEventListener("click",async e=>{
 const b=e.target.closest("[data-view],[data-action]");if(!b)return;
 if(b.dataset.view){setView(b.dataset.view);return}
 const a=b.dataset.action,id=b.dataset.id;
 switch(a){
 case "crew":case "activity":setView(a);break;
 case "notification-enable":await changeNotifications("enable");break;
 case "notification-disable":await changeNotifications("disable");break;
 case "notification-skip":await changeNotifications("skip");break;
 case "notification-remove":await changeNotifications("remove");break;
 case "notification-test":await changeNotifications("test");break;
 case "notification-retry":await refreshPreferences();break;
 case "notification-edit":openReminderPreferences();break;
 case "check-updates":await checkUpdates(true);break;
 case "refresh-app":await refreshApp();break;
 case "prev-week":if(canGoBack()){selectedWeek=moveDate(selectedWeek,-7);render();refreshStrava();refreshDaily();}break;
 case "next-week":selectedWeek=moveDate(selectedWeek,7);render();refreshStrava();refreshDaily();break;
 case "strava-connect":await stravaAction("begin");break;
 case "strava-retry":await refreshStrava();break;
 case "setup-settings":setView("settings");break;
 case "continue-setup":view="home";render();if(stage()==="checking")refreshStrava();break;
 case "initial-goals":if(stage()==="goals"){selectedWeek=nowWeek();openGoals();}break;
 case "strava-sync":await refreshStrava(true);break;
 case "strava-setup":await stravaAction("setup-webhook");break;
 case "strava-disconnect":if(confirm("Disconnect Strava and remove your imported runs? Your manual activities will remain."))await stravaAction("disconnect");break;
 case "goals":openGoals();break;
 case "copy-goals":{const p=getProgress(snapshot,snapshot.me,moveDate(selectedWeek,-7));if(p.target){$("#goal-form").elements.miles.value=p.runGoal;$("#goal-form").elements.lifts.value=p.liftGoal;}break}
 case "log":openLog();break;
 case "edit-activity":openLog(id);break;
 case "kind":if(!["lift","rest"].includes(b.dataset.kind))break;modalKind=b.dataset.kind;document.querySelectorAll(".checkin-option").forEach(x=>x.classList.toggle("selected",x===b));$("#lift-title-label").classList.toggle("hidden",modalKind!=="lift");break;
 case "close":closeDialog();break;
 case "delete-confirm":dialog("Delete check-in?",'<p class="hint">This will remove the activity from your log and your group activity.</p>'+button("Delete","delete","button danger")+button("Cancel","close","button ghost"));break;
 case "delete":await mutation(()=>db.deleteActivity(modalId),"Check-in deleted");break;
 case "invite":openInvite();break;
 case "copy-code":await copyText(snapshot.crew.invite_code);break;
 case "copy-invite":{const url=new URL("./",location.href);url.searchParams.set("join",snapshot.crew.invite_code);await copyText(url.href);break}
 case "name":dialog("Edit display name",'<form class="form" id="name-form"><label>Name<input name="name" maxlength="40" required value="'+esc(me()?.name)+'"></label><div id="form-error" class="error"></div><button type="submit" class="button primary">Save name</button></form>');break;
 case "auth-signin":authMode="signin";render();break;
 case "auth-signup":authMode="signup";render();break;
 case "reset-demo":snapshot=db.resetDemo();selectedWeek=nowWeek();render();toast("Demo reset");break;
 case "signout":if(busy||notificationBusy)break;busy=true;clearPrivateSync();try{await push.disableDevice().catch(()=>{});await db.signOut();snapshot=null;view="home";selectedWeek=nowWeek();render();}finally{busy=false;}break;
 case "retry":await refresh();break;
 }
});
document.addEventListener("submit",async e=>{
 const f=e.target;if(!["goal-form","log-form","name-form","auth-form","crew-form","notification-form"].includes(f.id))return;e.preventDefault();if(busy)return;
 const data=Object.fromEntries(new FormData(f));
 if(f.id==="notification-form"){
  busy=true;
  try{prefs=await db.saveReminders({...prefs,reminder_minute:toMinute(data.minute),quiet_start:toMinute(data.quiet_start),quiet_end:toMinute(data.quiet_end),daily:!!data.daily,weekly:!!data.weekly,celebrations:!!data.celebrations});closeDialog();render();toast("Preferences saved");}
  catch(err){$("#form-error").textContent=err.message;}finally{busy=false;}
  return;
 }
 if(f.id==="goal-form"&&["goals","ready"].includes(stage()))await mutation(()=>db.saveGoal(selectedWeek,data.miles,data.lifts),"Goals saved");
 if(f.id==="log-form"&&stage()==="ready")await mutation(()=>db.saveActivity(validateManualCheckIn(validateActivity({kind:modalKind,activity_date:data.date,note:data.note,title:data.title},localDate(),myStart())),modalId),modalId?"Activity updated":"Activity saved");
 if(f.id==="name-form")await mutation(()=>db.setName(data.name),"Name updated");
 if(f.id==="crew-form")await mutation(()=>db.joinCrew(data.name,data.code),"Welcome to your group",false);
 if(f.id==="auth-form"){
  busy=true;const submit=f.querySelector('button[type="submit"]');submit.disabled=true;
  try{const success=await db.auth(authMode,data.email,data.password);if(success){busy=false;await refresh();}else{authMode="confirm";render();window.scrollTo(0,0);document.querySelector(".main-shell")?.scrollTo(0,0);}}
  catch(err){$("#form-error").textContent=err.message;}finally{busy=false;submit.disabled=false;}
 }
});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){checkUpdates(view==="settings");if(db.connected&&snapshot?.crew&&!$("#dialog").open&&!busy)refresh();}});
window.addEventListener("focus",()=>{if(!document.hidden)checkUpdates(view==="settings");});
window.addEventListener("online",()=>{checkUpdates(view==="settings");if(db.connected&&!busy&&!$("#dialog").open)refresh()});

const stravaReturn=new URLSearchParams(location.search).get("strava");
if(stravaReturn){const url=new URL(location.href);url.searchParams.delete("strava");history.replaceState(null,"",url.pathname+url.search+url.hash);view="home";}
const notificationWeek=new URLSearchParams(location.search).get("week");
if(notificationWeek&&/^\d{4}-\d{2}-\d{2}$/.test(notificationWeek)&&weekStart(notificationWeek)===notificationWeek){selectedWeek=notificationWeek;view="home";const u=new URL(location.href);u.searchParams.delete("week");history.replaceState(null,"",u.pathname+u.search+u.hash);}
db.acceptAuthRedirect();await refresh();if(stravaReturn&&snapshot?.crew)toast(stravaReturn==="connected"?"Strava connected":stravaReturn==="already-linked"?"That Strava account is already linked.":"Strava connection was not completed.",stravaReturn!=="connected");
checkUpdates();setInterval(()=>{if(!document.hidden){checkUpdates(view==="settings");if(!busy&&!$("#dialog").open&&(selectedWeek===nowWeek()||stage()!=="ready"))refreshStrava();}},60000);
if("serviceWorker" in navigator && location.protocol==="https:")navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{});


