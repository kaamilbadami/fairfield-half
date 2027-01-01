export function easternDate(value=new Date()){
 const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));
 const get=t=>parts.find(p=>p.type===t)?.value;
 return get("year")+"-"+get("month")+"-"+get("day");
}
export function dayShift(date,n){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function validDate(date){return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+"T12:00:00Z"))&&new Date(date+"T12:00:00Z").toISOString().slice(0,10)===date;}
export function monday(date=easternDate()){const d=new Date(date+"T12:00:00Z");return dayShift(date,-((d.getUTCDay()+6)%7));}
export function activityId(a){return /^\d+$/.test(String(a.id_str||""))?String(a.id_str):Number.isSafeInteger(a.id)&&a.id>0?String(a.id):null;}
export function normalizeRuns(activities,from,to,owner){
 const unique=new Map();
 for(const a of activities){
  const id=activityId(a),meters=Number(a.distance);
  if(!id||String(a.athlete?.id)!==String(owner)||!["Run","TrailRun","VirtualRun"].includes(a.sport_type||a.type)||!Number.isFinite(meters)||meters<=0||meters>1000000||!Number.isFinite(Date.parse(a.start_date)))continue;
  const date=easternDate(a.start_date);if(date<from||date>to)continue;
  // Deliberately includes manually entered Strava runs. Never store GPS, activity names, or raw API payloads.
  unique.set(id,{activity_id:id,activity_date:date,meters});
 }
 return [...unique.values()];
}
export function epochBounds(from,to){return {after:Math.floor(Date.parse(dayShift(from,-1)+"T00:00:00Z")/1000),before:Math.floor(Date.parse(dayShift(to,2)+"T00:00:00Z")/1000)};}
export function publicRuns(rows){return rows.map(r=>({id:"strava-"+r.activity_id,activity_date:r.activity_date,kind:"run",miles:Number(r.meters)/1609.344,source:"strava"}));}
export function allowedScope(scope){return typeof scope==="string"&&scope.split(",").includes("activity:read");}
