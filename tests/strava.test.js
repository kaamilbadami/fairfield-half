import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {getPersonalProgress,getProgress} from '../docs/model.js';
const {normalizeRuns,publicRuns,monday,easternDate,validDate,allowedScope}=await import('data:text/javascript;base64,'+Buffer.from(await readFile(new URL('../supabase/functions/fairfield-strava/core.ts',import.meta.url),'utf8')).toString('base64'));
test('Strava manual runs count; duplicate IDs and other sports/owners are filtered',()=>{
const a={athlete:{id:42},sport_type:'Run',id_str:'90071992547409931',distance:8046.72,start_date:'2027-01-02T02:00:00Z',manual:true};
const runs=normalizeRuns([a,{...a,distance:3218.688},{...a,id_str:'2',sport_type:'Ride'},{...a,id_str:'3',athlete:{id:1}},{...a,id_str:'4',start_date:'2026-12-31T13:00:00Z'}],'2027-01-01','2027-01-03','42');
assert.deepEqual(runs,[{activity_id:'90071992547409931',activity_date:'2027-01-01',meters:3218.688}]);
assert.equal(publicRuns(runs)[0].miles,2);
assert.equal(monday('2027-01-01'),'2026-12-28');assert.equal(easternDate('2027-01-02T02:00:00Z'),'2027-01-01');assert.equal(validDate('2027-02-30'),false);assert.equal(allowedScope('read,activity:read'),true);assert.equal(allowedScope('read'),false);
});
test('private mileage replaces manual mileage for the owner only; shared snapshot remains unchanged',()=>{
const snapshot={me:'a',members:[{user_id:'a',start_date:'2027-01-01'},{user_id:'b',start_date:'2027-01-01'}],goals:[{user_id:'a',week_start:'2026-12-28',run_miles:10,lift_sessions:2}],activities:[{user_id:'a',kind:'run',miles:7,activity_date:'2027-01-01'},{user_id:'a',kind:'lift',miles:0,activity_date:'2027-01-01'},{user_id:'b',kind:'run',miles:3,activity_date:'2027-01-01'}]};
const sync={connected:true,ready:true,week:'2026-12-28',runs:[{id:'strava-1',kind:'run',miles:2,activity_date:'2027-01-01',source:'strava'}]};
const p=getPersonalProgress(snapshot,'a','2026-12-28',sync);
assert.equal(p.miles,2);assert.equal(p.lifts,1);assert.equal(p.rp,20);assert.equal(getProgress(snapshot,'a','2026-12-28').miles,7);assert.equal(getPersonalProgress(snapshot,'b','2026-12-28',sync).miles,3);assert.equal(snapshot.activities.length,3);assert.equal(getPersonalProgress(snapshot,'a','2027-01-04',sync).stravaReady,false);
});
