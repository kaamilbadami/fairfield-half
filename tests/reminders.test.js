import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {localDate,weekStart,moveDate} from '../docs/model.js';
const source=await readFile(new URL('../supabase/functions/fairfield-strava/reminders.ts',import.meta.url),'utf8');
const {easternClock,inQuiet,reminderWindow,validSubscription,reminderCandidates}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const p={enabled:true,reminder_minute:1200,quiet_start:1320,quiet_end:480,daily:true,weekly:true,celebrations:true};
const clock={date:'2027-01-07',weekday:'Thu',minute:1200};
const current={week:'2027-01-04',days:[{date:clock.date,status:'due'}],covered:true,runGoal:12,liftGoal:2,miles:4,lifts:1};
test('Eastern local date and reminder clock agree across midnight, daylight saving and travel',()=>{
 assert.equal(localDate(new Date('2027-01-02T02:00:00Z')),'2027-01-01');
 assert.equal(easternClock(new Date('2027-01-08T01:00:00Z')).minute,1200);
 assert.equal(easternClock(new Date('2027-07-09T00:00:00Z')).minute,1200);
 assert.equal(easternClock(new Date('2027-03-14T07:00:00Z')).minute,180);
 assert.equal(weekStart('2027-01-01'),'2026-12-28');
 assert.equal(moveDate('2027-03-13',2),'2027-03-15');
});
test('reminder window, quiet hours and opt out',()=>{
 assert.equal(reminderWindow(p,clock),true);
 assert.equal(reminderWindow(p,{...clock,minute:1259}),true);
 assert.equal(reminderWindow(p,{...clock,minute:1260}),false);
 assert.equal(reminderWindow({...p,enabled:false},clock),false);
 assert.equal(reminderWindow({...p,quiet_start:1190},clock),false);
 assert.equal(inQuiet(30,1320,480),true);
 assert.equal(inQuiet(900,1320,480),false);
 assert.equal(inQuiet(900,800,800),false);
});
test('no incomplete reminder for completed, upcoming, unverified or pending-sync day',()=>{
 assert.equal(reminderCandidates(p,clock,current)[0].kind,'daily');
 for(const status of ['completed','pending-sync','upcoming']){
  const r=reminderCandidates(p,clock,{...current,days:[{date:clock.date,status}]});
  assert.equal(r.some(x=>x.kind==='daily'),false);
 }
 assert.deepEqual(reminderCandidates(p,clock,{...current,covered:false}),[]);
});
test('goal celebration and progress nudge respect prefs; zero goals never celebrate',()=>{
 const done={...current,days:[{date:clock.date,status:'completed'}],miles:12,lifts:2};
 assert.equal(reminderCandidates(p,clock,done)[0].kind,'goal');
 assert.deepEqual(reminderCandidates({...p,celebrations:false},clock,done),[]);
 assert.equal(reminderCandidates(p,clock,{...done,miles:4})[0].kind,'progress');
 assert.deepEqual(reminderCandidates(p,clock,{...done,runGoal:0,liftGoal:0}),[]);
});
test('weekly summary is owner-specific and only offered after recent coverage',()=>{
 const monday={date:'2027-01-11',weekday:'Mon',minute:1200};
 const cur={...current,week:'2027-01-11',days:[{date:monday.date,status:'completed'}]};
 const prev={...current,days:[{date:clock.date,status:'completed'}]};
 assert.equal(reminderCandidates(p,monday,cur,prev)[0].kind,'summary');
 assert.deepEqual(reminderCandidates(p,monday,cur,{...prev,covered:false}),[]);
});
test('push endpoint allowlist blocks arbitrary destinations, credentials, ports and malformed keys',()=>{
 const sub={endpoint:'https://web.push.apple.com/Qabc',keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}};
 assert.equal(validSubscription(sub),true);
 for(const endpoint of ['http://web.push.apple.com/x','https://web.push.apple.com.evil.com/x','https://evil.com/x','https://127.0.0.1/x','https://web.push.apple.com:444/x','https://x@y.push.apple.com/x']){
  assert.equal(validSubscription({...sub,endpoint}),false);
 }
 assert.equal(validSubscription({...sub,keys:{p256dh:'a',auth:'b'}}),false);
});
test('SQL explicitly restricts service RPCs and claims uniqueness',async()=>{
 const sql=await readFile(new URL('../supabase/migrations/20270101230000_daily_push.sql',import.meta.url),'utf8');
 assert.match(sql,/primary key\(user_id,day\)/);
 assert.match(sql,/unique index ff_push_once_week/);
 assert.match(sql,/revoke execute on function public\.ff_daily_data\(uuid,date\).*from public,anon,authenticated/);
 assert.match(sql,/select public\.ff_daily_data\(auth\.uid\(\),p_week\)/);
 assert.match(sql,/ff_push_subscriptions enable row level security/);
 assert.match(sql,/day\+2/);
 assert.match(sql,/checked_at>v_now-interval '6 days'/);
 assert.match(sql,/invalidated_at<=lock_until-interval '3 minutes'/);
});
