import * as db from "./backend.js";
import {release,fetchRelease,compareRelease,databaseStatus} from "./updates.js";
import {localDate,moveDate,weekStart,weekEnd,weekLabel,shortDate,daysUntilRace,getProgress,numberFmt,initials,PALETTE,accountStart,firstTrackingWeek,trackingDays,trackingWeekLabel,validateActivity} from "./model.js";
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
 x:'<path d="m6 6 12 12M18 6 6 18"/>', heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>',
 edit:'<path d="m14 5 5 5M3 21l5-1L21 7l-5-5L3 15v6z"/>',
 flag:'<path d="M5 22V3m0 2c5-5 9 4 15 0v12c-6 4-10-5-15 0"/>',
 copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V3H3v13h5"/>',
 refresh:'<path d="M20 11a8 8 0 0 0-14-5L3 9m0-6v6h6M4 13a8 8 0 0 0 14 5l3-3m0 6v-6h-6"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
};
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+(icons[k]||icons.activity)+'</svg>';
document.querySelectorAll("[data-icon]").forEach(e=>e.innerHTML=icon(e.dataset.icon));
let snapshot=null,view="home",selectedWeek=weekStart(),authMode="signin",crewMode="create",busy=false,toastTimer,modalKind="run",modalId=null;
const RELOAD_KEY="fairfield-app-reload-v1";
try{
 const saved=JSON.parse(sessionStorage.getItem(RELOAD_KEY)||"null");
 if(saved?.restore){
  if(["home","crew","activity","settings"].includes(saved.view))view=saved.view;
  if(/^\d{4}-\d{2}-\d{2}$/.test(saved.week||"")&&weekStart(saved.week)===saved.week)selectedWeek=saved.week;
  sessionStorage.setItem(RELOAD_KEY,JSON.stringify({...saved,restore:false}));
 }
}catch{}
const nowWeek=()=>weekStart();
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
 const noTarget=goal===null?"Not set":goal===0?"No target":pct+"% of goal";
 const remain=goal>0?(value>=goal?"Goal met":numberFmt(goal-value)+(run?" mi":" lifts")+" left"):"";
 return '<section class="card stat" style="--accent:'+accent+'"><div class="stat-name">'+icon(kind)+(run?"Running":"Lifting")+'</div><div class="stat-value">'+numberFmt(value)+' <small>'+(goal===null?(run?"mi":"sessions"):"/ "+numberFmt(goal)+(run?" mi":" lifts"))+'</small></div>'+progressBar(pct,accent)+'<div class="progress-meta"><span>'+esc(noTarget)+'</span><strong>'+esc(remain)+'</strong></div></section>';
}
function weekStrip(p){const days=trackingDays(selectedWeek,myStart());return '<div class="week-strip" style="grid-template-columns:repeat('+Math.max(1,days.length)+',1fr)">'+days.map(({date:d,weekday:i})=>{const today=d===localDate(),acts=p.acts.filter(a=>a.activity_date===d),work=acts.some(a=>a.kind!=="rest"),rest=acts.length&&!work;return '<div class="week-day'+(today?" today":"")+'"><span>'+["M","T","W","T","F","S","S"][i]+'</span><span class="day-icon'+(work?" done":rest?" rest":"")+'" title="'+esc(shortDate(d))+'">'+(work?icon("check"):rest?icon("rest"):parseInt(d.slice(-2),10))+'</span></div>'}).join("")+'</div>'}
function memberRow(m){
 const p=getProgress(snapshot,m.user_id,selectedWeek),mine=m.user_id===snapshot.me;
 const line=(label,val,goal,pct,accent)=>'<div class="member-line"><span>'+label+'</span>'+progressBar(pct,accent)+'<strong>'+numberFmt(val)+(goal===null?" · no goal":" / "+numberFmt(goal))+'</strong></div>';
 const notStarted=m.start_date&&m.start_date>weekEnd(selectedWeek);
 const chip=notStarted?"Not started":p.complete?"Goals met":p.score===null?(p.target?"No targets":"No goals set"):p.score+"%";
 return '<div class="crew-member"><div class="row">'+avatar(m.user_id)+'<div class="spacer member-name">'+esc(m.name)+(mine?"<small>You</small>":"")+'</div><span class="pill'+(p.complete?"":" pending")+'">'+chip+'</span></div><div class="member-lines">'+line("Miles",p.miles,p.runGoal,p.rp,"var(--lime)")+line("Lifts",p.lifts,p.liftGoal,p.lp,"var(--cyan)")+'</div></div>';
}
function feedItem(a){
 const liked=(a.reactions||[]).includes(snapshot.me);
 return '<article class="feed-item">'+avatar(a.user_id)+'<div class="feed-text"><strong>'+esc(member(a.user_id).name)+' · '+esc(actText(a))+'</strong>'+(a.note?'<p>'+esc(a.note)+'</p>':"")+'<div class="feed-time">'+esc(shortDate(a.activity_date))+'</div></div><button class="reaction'+(liked?" liked":"")+'" data-action="react" data-id="'+esc(a.id)+'" aria-pressed="'+liked+'" aria-label="Kudos">'+icon("heart")+'<span>'+(a.reactions||[]).length+'</span></button></article>';
}
function crewCard(){return '<section class="card stack"><div class="section-head"><h2>Group this week</h2>'+button("View group","crew","button compact ghost")+'</div><div class="crew-list">'+snapshot.members.map(memberRow).join("")+'</div></section>'}
function feedCard(n=5){const acts=sortedActs().slice(0,n);return '<section class="card stack"><div class="section-head"><h2>Recent check-ins</h2>'+button("All activity","activity","button compact ghost")+'</div><div class="feed-list">'+(acts.length?acts.map(feedItem).join(""):empty("No activity yet."))+'</div></section>'}
function home(){
 const p=getProgress(snapshot,snapshot.me,selectedWeek),days=daysUntilRace();
 return '<div class="section-head"><div><h1>Hi, '+esc(me()?.name||"there")+'</h1></div>'+button("Log activity","log","button primary","plus")+'</div>'+
 '<section class="hero"><div><div class="small-label">Race day</div><h2>Fairfield Half</h2><p>Sunday, June 6, 2027 · Fairfield, CT</p></div><div class="countdown"><strong>'+days+'</strong><span>Days to go</span></div></section>'+
 '<div class="section-head"><div><h2>Your week</h2><p class="sub">'+(selectedWeek===nowWeek()?"Current training week":"Selected training week")+'</p></div>'+dateSelector()+'</div>'+
 '<div class="stat-grid">'+stat("run",p)+stat("lift",p)+'</div>'+
 '<section class="card stack"><div class="section-head"><div><h2>Training calendar</h2></div>'+button(p.target?"Edit goals":"Set goals","goals","button compact ghost","edit")+'</div>'+weekStrip(p)+'</section>'+
 '<div class="dashboard-grid">'+crewCard()+feedCard()+'</div>';
}
function crew(){
 const count=snapshot.members.length;
 return '<div class="section-head"><div><h1>'+esc(snapshot.crew.name)+'</h1><p class="sub">'+count+' '+(count===1?"member":"members")+' · Each person sets their own goals</p></div>'+button("Invite","invite","button primary","users")+'</div>'+
 '<section class="card stack"><div class="section-head"><div><h2>Weekly goals</h2></div>'+dateSelector()+'</div><div class="crew-list">'+snapshot.members.map(memberRow).join("")+'</div></section>'+
 feedCard(12);
}
function activity(){
 const all=sortedActs(),mine=all.filter(a=>a.user_id===snapshot.me);
 return '<div class="section-head"><div><h1>Activity</h1></div>'+button("Log activity","log","button primary","plus")+'</div>'+
 '<div class="section-head"><h2>Your log</h2><span class="muted small">'+mine.length+' check-ins</span></div>'+
 '<div class="stack">'+(mine.length?mine.map(a=>'<article class="history-item"><div class="history-symbol '+esc(a.kind)+'">'+icon(a.kind)+'</div><div class="spacer"><strong>'+esc(actText(a))+'</strong><p class="muted small">'+esc(shortDate(a.activity_date,{weekday:"short",month:"short",day:"numeric"}))+(a.note?" · "+esc(a.note):"")+'</p></div><button class="icon-button" data-action="edit-activity" data-id="'+esc(a.id)+'" aria-label="Edit activity">'+icon("edit")+'</button></article>').join(""):empty("No activity logged yet."))+'</div>'+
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
 if(busy||$("#dialog").open||document.hidden||!navigator.onLine)return false;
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
 return '<div><h1>Settings</h1></div>'+
 '<section class="card stack"><h2>Profile</h2><div class="row">'+avatar(snapshot.me)+'<div class="spacer"><strong>'+esc(me()?.name)+'</strong><p class="muted small">'+esc(snapshot.crew.name)+'</p></div>'+button("Edit name","name","button compact ghost")+'</div></section>'+
 '<section class="card stack"><h2>Your training</h2><p class="hint">Set and edit your weekly running and lifting goals.</p>'+dateSelector()+button("Edit selected week","goals","button","edit")+'</section>'+
 '<section class="card stack"><h2>Invite friends</h2><p class="hint">Only signed-in members who join with the invite code can see shared data.</p>'+button("Group invite","invite","button","copy")+'</section>'+
 '<section class="card stack"><h2>Install the app</h2>'+(installed()?'<p class="hint">You are using the home screen app.</p>':'<div class="install-instructions"><div><strong>iPhone:</strong> Open this link in Safari, tap Share, then Add to Home Screen.</div><div><strong>Android:</strong> Open in Chrome, tap the menu, then Install app or Add to Home screen.</div></div>')+'</section>'+
 updateSettings()+
 '<section class="card stack"><h2>'+(!db.connected?"Demo mode":"Account")+'</h2><p class="hint">'+(!db.connected?"Example data is saved on this device only. Group sharing is not enabled until the backend is connected.":"Training records are private to your group.")+'</p>'+(!db.connected?button("Reset demo","reset-demo","button danger"):button("Sign out","signout","button danger"))+'</section>';
}
function authPage(message=""){
 const signup=authMode==="signup";
 return '<div class="auth-wrap"><section class="card form-card stack"><div class="brand"><span class="mark">F<span>↗</span></span><div>FAIRFIELD HALF<span class="brand-sub">JUNE 6, 2027</span></div></div><h1>'+(signup?"Create account":"Sign in")+'</h1><p class="muted">Fairfield Half training group</p><div class="tabs"><button data-action="auth-signin" class="'+(!signup?"selected":"")+'">Sign in</button><button data-action="auth-signup" class="'+(signup?"selected":"")+'">Create account</button></div><form id="auth-form" class="form"><label>Email<input type="email" name="email" autocomplete="email" required placeholder="you@example.com"></label><label>Password<input name="password" type="password" autocomplete="'+(signup?"new-password":"current-password")+'" required minlength="8" placeholder="At least 8 characters"></label><div class="error" id="form-error">'+esc(message)+'</div><button class="button primary" type="submit">'+(signup?"Create account":"Sign in")+'</button></form></section></div>';
}
function crewSetup(){
 const create=crewMode==="create",invite=new URLSearchParams(location.search).get("join")||"";
 return '<div class="auth-wrap"><section class="card form-card stack"><h1>Join or create a group</h1><p class="muted">Start a group or use the code someone sent you.</p><div class="tabs"><button data-action="crew-create" class="'+(create?"selected":"")+'">Create group</button><button data-action="crew-join" class="'+(!create?"selected":"")+'">Join group</button></div><form id="crew-form" class="form"><label>Your display name<input name="name" required maxlength="40" placeholder="First name"></label>'+(create?'<label>Group name<input name="crew" required maxlength="40" value="Fairfield Half"></label>':'<label>Invite code<input name="code" required maxlength="32" value="'+esc(invite)+'" placeholder="Paste code"></label>')+'<div class="error" id="form-error"></div><button class="button primary" type="submit">'+(create?"Create group":"Join group")+'</button></form>'+button("Sign out","signout","button ghost")+'</section></div>';
}
function render(){
 const logged=!!snapshot?.crew;document.body.classList.toggle("anon",!logged);
 $("#mobile-nav").classList.toggle("hidden",!logged);
 if(!logged){notice("");$("#main").innerHTML=snapshot?crewSetup():authPage();return}
 if(firstWeek()&&selectedWeek<firstWeek())selectedWeek=firstWeek();
 $("#connection").textContent=db.connected?"":"Demo";$("#connection").classList.toggle("demo",!db.connected);$("#connection").classList.toggle("hidden",db.connected);
 $("#profile-button").textContent=initials(me()?.name);
 $("#page-label").textContent={home:"Overview",crew:"Group",activity:"Activity",settings:"Settings"}[view]||"Overview";
 document.querySelectorAll("[data-view]").forEach(b=>{b.classList.toggle("active",b.dataset.view===view);if(b.closest("nav"))b.setAttribute("aria-current",b.dataset.view===view?"page":"false")});
 notice(db.connected?"":"Demo mode — fictional example group. Changes are saved on this device only.");
 const page={home,crew,activity,settings}[view]||home;
 $("#main").innerHTML=page();renderUpdateStatus();
}
function setView(v){if(!snapshot?.crew)return;if(v==="log"){openLog();return}view=v;render();if(v==="settings")checkUpdates(true);window.scrollTo({top:0,behavior:"instant"});}
function dialog(title,content){$("#dialog-content").innerHTML='<div class="section-head"><h2>'+esc(title)+'</h2><button class="icon-button" data-action="close" aria-label="Close">'+icon("x")+'</button></div>'+content;const d=$("#dialog");if(!d.open)d.showModal();}
function closeDialog(){if($("#dialog").open)$("#dialog").close();}
function openGoals(){
 const p=getProgress(snapshot,snapshot.me,selectedWeek),prev=getProgress(snapshot,snapshot.me,moveDate(selectedWeek,-7));
 dialog("Set weekly goals",'<form class="form" id="goal-form"><p class="hint">'+esc(displayWeek())+' · Choose targets for the displayed dates. Enter zero when you have no target for that activity.</p><div class="goal-inputs"><label>Running miles<input name="miles" type="number" min="0" max="300" step=".01" required value="'+esc(p.runGoal??"")+'" placeholder="Miles"></label><label>Lift sessions<input name="lifts" type="number" min="0" max="21" step="1" required value="'+esc(p.liftGoal??"")+'" placeholder="Sessions"></label></div>'+(prev.target?button("Copy last week's goals","copy-goals","button ghost"):"")+'<div class="error" id="form-error"></div><button type="submit" class="button primary">Save goals</button></form>');
}
function openLog(id=null){
 const existing=id?snapshot.activities.find(a=>a.id===id&&a.user_id===snapshot.me):null;
 if(id&&!existing)return;modalId=id;modalKind=existing?.kind||"run";
 const option=k=>'<button type="button" class="checkin-option'+(modalKind===k?" selected":"")+'" data-action="kind" data-kind="'+k+'">'+icon(k)+({run:"Run",lift:"Lift",rest:"Rest day"})[k]+'</button>';
 dialog(existing?"Edit activity":"Log activity",'<form id="log-form" class="form"><div class="checkin-options">'+["run","lift","rest"].map(option).join("")+'</div><label id="miles-label" class="'+(modalKind!=="run"?"hidden":"")+'">Distance (miles)<input name="miles" type="number" min=".01" max="150" step=".01" '+(modalKind==="run"?"required":"")+' value="'+esc(existing?.kind==="run"?existing.miles:"")+'" placeholder="0.0" inputmode="decimal"></label><label id="lift-title-label" class="'+(modalKind!=="lift"?"hidden":"")+'">Workout title (optional)<input name="title" maxlength="60" value="'+esc(existing?.kind==="lift"?existing.title||"":"")+'" placeholder="Upper, lower, push, pull…"></label><label>Date<input type="date" name="date" value="'+esc(existing?.activity_date||localDate())+'" min="'+esc(myStart()||"")+'" max="'+localDate()+'" required></label><label>Note (optional)<textarea name="note" rows="2" maxlength="180" placeholder="How did it go?">'+esc(existing?.note||"")+'</textarea></label><div class="error" id="form-error"></div><button class="button primary" type="submit">'+(existing?"Save changes":"Save activity")+'</button>'+(existing?button("Delete check-in","delete-confirm","button danger"):"")+'</form>');
}
function openInvite(){
 const code=snapshot.crew.invite_code;
 if(!db.connected){dialog("Invite friends",'<p class="hint">This is a local demo. Once a Supabase backend is connected, your real group will receive a private invite code.</p>');return}
 dialog("Invite friends",'<p class="hint">Send this code to your friends. They can create an account, then join your group.</p><div class="invite-code">'+esc(code)+'</div>'+button("Copy invite link","copy-invite","button primary","copy")+button("Copy code only","copy-code","button ghost","copy"));
}
async function mutation(fn,success,close=true){
 if(busy)return;busy=true;try{snapshot=await fn();if(close)closeDialog();render();toast(success);}catch(e){const err=$("#form-error");if(err)err.textContent=e.message;else toast(e.message,true);}finally{busy=false;}
}
async function refresh(showToast=false){
 try{if(busy)return;const result=await db.getSnapshot();snapshot=result;render();if(showToast)toast("Group updated");}catch(e){if(snapshot)toast(e.message,true);else{document.body.classList.add("anon");$("#main").innerHTML='<section class="card form-card stack"><h1>Connection issue</h1><p class="hint">'+esc(e.message)+'</p>'+button("Try again","retry","button primary")+button("Sign out","signout","button ghost")+'</section>';}}
}
async function copyText(value){try{await navigator.clipboard.writeText(value);toast("Copied");}catch{dialog("Copy invite",'<p class="hint">Select and copy the text below.</p><input readonly value="'+esc(value)+'" style="width:100%;padding:12px">');}}
document.addEventListener("click",async e=>{
 const b=e.target.closest("[data-view],[data-action]");if(!b)return;
 if(b.dataset.view){setView(b.dataset.view);return}
 const a=b.dataset.action,id=b.dataset.id;
 switch(a){
 case "crew":case "activity":setView(a);break;
 case "check-updates":await checkUpdates(true);break;
 case "refresh-app":await refreshApp();break;
 case "prev-week":if(canGoBack()){selectedWeek=moveDate(selectedWeek,-7);render();}break;
 case "next-week":selectedWeek=moveDate(selectedWeek,7);render();break;
 case "goals":openGoals();break;
 case "copy-goals":{const p=getProgress(snapshot,snapshot.me,moveDate(selectedWeek,-7));if(p.target){$("#goal-form").elements.miles.value=p.runGoal;$("#goal-form").elements.lifts.value=p.liftGoal;}break}
 case "log":openLog();break;
 case "edit-activity":openLog(id);break;
 case "kind":modalKind=b.dataset.kind;document.querySelectorAll(".checkin-option").forEach(x=>x.classList.toggle("selected",x===b));$("#miles-label").classList.toggle("hidden",modalKind!=="run");$("#log-form").elements.miles.required=modalKind==="run";$("#lift-title-label").classList.toggle("hidden",modalKind!=="lift");break;
 case "close":closeDialog();break;
 case "delete-confirm":dialog("Delete check-in?",'<p class="hint">This will remove the activity from your log and your group activity.</p>'+button("Delete","delete","button danger")+button("Cancel","close","button ghost"));break;
 case "delete":await mutation(()=>db.deleteActivity(modalId),"Check-in deleted");break;
 case "react":await mutation(()=>db.toggleReaction(id),"Updated",false);break;
 case "invite":openInvite();break;
 case "copy-code":await copyText(snapshot.crew.invite_code);break;
 case "copy-invite":{const url=new URL("./",location.href);url.searchParams.set("join",snapshot.crew.invite_code);await copyText(url.href);break}
 case "name":dialog("Edit display name",'<form class="form" id="name-form"><label>Name<input name="name" maxlength="40" required value="'+esc(me()?.name)+'"></label><div id="form-error" class="error"></div><button type="submit" class="button primary">Save name</button></form>');break;
 case "auth-signin":authMode="signin";render();break;
 case "auth-signup":authMode="signup";render();break;
 case "crew-create":crewMode="create";render();break;
 case "crew-join":crewMode="join";render();break;
 case "reset-demo":snapshot=db.resetDemo();selectedWeek=nowWeek();render();toast("Demo reset");break;
 case "signout":await db.signOut();snapshot=null;render();break;
 case "retry":await refresh();break;
 }
});
document.addEventListener("submit",async e=>{
 const f=e.target;if(!["goal-form","log-form","name-form","auth-form","crew-form"].includes(f.id))return;e.preventDefault();if(busy)return;
 const data=Object.fromEntries(new FormData(f));
 if(f.id==="goal-form")await mutation(()=>db.saveGoal(selectedWeek,data.miles,data.lifts),"Goals saved");
 if(f.id==="log-form")await mutation(()=>db.saveActivity(validateActivity({kind:modalKind,miles:data.miles,activity_date:data.date,note:data.note,title:data.title},localDate(),myStart()),modalId),modalId?"Activity updated":"Activity saved");
 if(f.id==="name-form")await mutation(()=>db.setName(data.name),"Name updated");
 if(f.id==="crew-form")await mutation(()=>crewMode==="create"?db.createCrew(data.name,data.crew):db.joinCrew(data.name,data.code),"Welcome to your group",false);
 if(f.id==="auth-form"){
  busy=true;const submit=f.querySelector('button[type="submit"]');submit.disabled=true;
  try{const success=await db.auth(authMode,data.email,data.password);if(success){busy=false;await refresh();}else{authMode="signin";render();$("#form-error").style.color="var(--lime)";$("#form-error").textContent="Check your email to confirm your account, then sign in.";}}
  catch(err){$("#form-error").textContent=err.message;}finally{busy=false;submit.disabled=false;}
 }
});
document.addEventListener("visibilitychange",()=>{if(!document.hidden){checkUpdates(view==="settings");if(db.connected&&snapshot?.crew&&!$("#dialog").open&&!busy)refresh();}});
window.addEventListener("focus",()=>{if(!document.hidden)checkUpdates(view==="settings");});
window.addEventListener("online",()=>{checkUpdates(view==="settings");if(db.connected&&!busy&&!$("#dialog").open)refresh()});
if(new URLSearchParams(location.search).has("join"))crewMode="join";
db.acceptAuthRedirect();await refresh();
checkUpdates();setInterval(()=>{if(!document.hidden)checkUpdates(view==="settings");},60000);
if("serviceWorker" in navigator && location.protocol==="https:")navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).catch(()=>{});
