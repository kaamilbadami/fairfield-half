import test from "node:test";
import assert from "node:assert/strict";
const memory=new Map();
globalThis.window={FAIRFIELD_CONFIG:{url:"",key:""}};
globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
const demo=await import("../docs/backend.js");
test("demo includes five different running targets",async()=>{
 const s=await demo.getSnapshot();assert.equal(s.members.length,5);assert.equal(new Set(s.goals.map(g=>g.run_miles)).size,5);
});
test("logging, editing, deleting and reacting persist locally",async()=>{
 const s=await demo.getSnapshot(), date=s.activities[0].activity_date;
 let n=await demo.saveActivity({kind:"lift",activity_date:date,note:"test",title:"Upper"});
 const a=n.activities.find(a=>a.note==="test");assert.equal(a.miles,0);assert.equal(a.title,"Upper");assert.equal(a.user_id,n.me);
 n=await demo.saveActivity({kind:"rest",activity_date:date,note:"edited"},a.id);assert.equal(n.activities.find(v=>v.id===a.id).kind,"rest");
 n=await demo.toggleReaction(a.id);assert.ok(n.activities.find(v=>v.id===a.id).reactions.includes(n.me));
 n=await demo.deleteActivity(a.id);assert.equal(n.activities.some(v=>v.id===a.id),false);
 assert.equal((await demo.getSnapshot()).activities.length,s.activities.length);
});
test("a user edits only their own demo goal",async()=>{
 const s=await demo.getSnapshot(),w=s.goals[0].week_start,n=await demo.saveGoal(w,12.5,2);
 assert.equal(n.goals.find(g=>g.user_id===s.me).run_miles,12.5);
 assert.deepEqual(n.goals.filter(g=>g.user_id!==s.me),s.goals.filter(g=>g.user_id!==s.me));
});


test("manual runs are rejected even at the backend client; legacy runs survive",async()=>{
 const s=await demo.getSnapshot(),date=s.activities[0].activity_date;
 await assert.rejects(demo.saveActivity({kind:"run",miles:3,activity_date:date}),/Add runs in Strava/);
 const lift=s.activities.find(a=>a.user_id===s.me&&a.kind==="lift");
 await assert.rejects(demo.saveActivity({kind:"run",miles:3,activity_date:date},lift.id),/Add runs in Strava/);
 assert.deepEqual(await demo.getSnapshot(),s);
});
