import test from "node:test";
import assert from "node:assert/strict";
import {weekStart,weekEnd,moveDate,dayDiff,daysUntilRace,percent,getProgress,validateActivity,validateGoal,trackingDays,trackingWeekLabel,firstTrackingWeek,onboardingStage,getPersonalProgress} from "../docs/model.js";
test("Monday-to-Sunday weeks cross year and month boundaries",()=>{
 assert.equal(weekStart("2027-01-01"),"2026-12-28");
 assert.equal(weekEnd("2026-12-28"),"2027-01-03");
 assert.equal(moveDate("2027-03-14",1),"2027-03-15");
 assert.equal(weekStart("2027-01-04"),"2027-01-04");
});
test("race day countdown",()=>{
 assert.equal(daysUntilRace("2027-01-01"),156);
 assert.equal(daysUntilRace("2027-06-06"),0);
 assert.equal(daysUntilRace("2027-06-07"),0);
 assert.equal(dayDiff("2027-03-13","2027-03-15"),2);
});
test("progress caps at 100%, never rewards overshooting or rounds up early",()=>{
 assert.equal(percent(12,10),100);
 assert.equal(percent(9.99,10),99);
 assert.equal(percent(0,0),null);
});
const snapshot={
 goals:[{user_id:"a",week_start:"2026-12-28",run_miles:8,lift_sessions:2},{user_id:"b",week_start:"2026-12-28",run_miles:4,lift_sessions:1}],
 activities:[
 {user_id:"a",kind:"run",miles:6,activity_date:"2027-01-01"},{user_id:"a",kind:"run",miles:2,activity_date:"2027-01-02"},
 {user_id:"a",kind:"run",miles:40,activity_date:"2027-01-04"},{user_id:"a",kind:"lift",miles:0,activity_date:"2026-12-31"},
 {user_id:"b",kind:"run",miles:2,activity_date:"2027-01-01"},{user_id:"b",kind:"rest",miles:0,activity_date:"2027-01-02"}]};
test("different users' weekly mileage goals are independent",()=>{
 const a=getProgress(snapshot,"a","2026-12-28"),b=getProgress(snapshot,"b","2026-12-28");
 assert.equal(a.miles,8);assert.equal(a.lifts,1);assert.equal(a.score,75);assert.equal(a.complete,false);
 assert.equal(b.miles,2);assert.equal(b.score,25);assert.equal(b.lifts,0);
});
test("no prescribed goal and no-target week are not scored as failures",()=>{
 assert.equal(getProgress(snapshot,"c","2026-12-28").score,null);
 snapshot.goals.push({user_id:"c",week_start:"2026-12-28",run_miles:0,lift_sessions:0});
 const c=getProgress(snapshot,"c","2026-12-28");assert.equal(c.score,null);assert.equal(c.rp,null);
});
test("input validation rejects future activity, invalid dates, invalid targets",()=>{
 assert.throws(()=>validateActivity({kind:"run",miles:-1,activity_date:"2027-01-01"},"2027-01-02"));
 assert.throws(()=>validateActivity({kind:"run",miles:2,activity_date:"2027-01-03"},"2027-01-02"));
 assert.throws(()=>validateActivity({kind:"run",miles:2,activity_date:"2027-02-30"},"2027-03-01"));
 assert.throws(()=>validateGoal(3,1.2));
 assert.deepEqual(validateGoal(9.25,2),{run_miles:9.25,lift_sessions:2});
 assert.equal(validateActivity({kind:"lift",miles:50,activity_date:"2027-01-01"},"2027-01-02").miles,0);
});

test("account creation starts a partial week and excludes earlier activity",()=>{
 const start="2027-01-01",w="2026-12-28";
 assert.equal(firstTrackingWeek(start),w);
 assert.equal(trackingWeekLabel(w,start),"Jan 1 – Jan 3");
 assert.deepEqual(trackingDays(w,start).map(d=>d.date),["2027-01-01","2027-01-02","2027-01-03"]);
 assert.throws(()=>validateActivity({kind:"run",miles:2,activity_date:"2026-12-31"},"2027-01-02",start));
 assert.equal(validateActivity({kind:"run",miles:2,activity_date:start},"2027-01-02",start).miles,2);
 const s={members:[{user_id:"a",start_date:start}],goals:[],activities:[{user_id:"a",kind:"run",miles:5,activity_date:"2026-12-31"},{user_id:"a",kind:"run",miles:2,activity_date:start}]};
 assert.equal(getProgress(s,"a",w).miles,2);
});


test("production setup requires verified owner connection before initial goals",()=>{
 const s={me:"new",crew:{id:"g"},goals:[{user_id:"other"}]};
 assert.equal(onboardingStage(s,null,null),"checking");
 assert.equal(onboardingStage(s,{connected:true},"other"),"checking");
 assert.equal(onboardingStage(s,{connected:false},"new"),"connect");
 assert.equal(onboardingStage(s,{connected:true},"new"),"goals");
 assert.equal(onboardingStage({...s,goals:[{user_id:"new",week_start:"2026-12-28"}]},{connected:true},"new"),"ready");
 assert.equal(onboardingStage({...s,goals:[{user_id:"new"}]},{connected:false},"new"),"connect");
 assert.equal(onboardingStage(s,null,null,false),"ready");
});
test("existing goals, lifts and historical manual runs survive reconnection without double counting",()=>{
 const s={...snapshot,me:"a",crew:{id:"g"}}, week="2026-12-28";
 const before=JSON.stringify(s);
 const synced={connected:true,ready:true,week,runs:[{source:"strava",kind:"run",miles:3.05,activity_date:"2027-01-01"}]};
 const p=getPersonalProgress(s,"a",week,synced);
 assert.equal(p.miles,3.05);assert.equal(p.lifts,1);assert.equal(p.runGoal,8);
 assert.equal(getPersonalProgress(s,"b",week,synced).miles,2);
 assert.equal(onboardingStage(s,{connected:false},"a"),"connect");
 assert.equal(onboardingStage(s,synced,"a"),"ready");
 assert.equal(JSON.stringify(s),before);
});
