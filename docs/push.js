import * as db from "./backend.js";
export function pushSupported(){return "Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;}
export async function registration(){
 if(!pushSupported())throw new Error("Open Fairfield Half from your iPhone Home Screen (iOS 16.4 or later).");
 await navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"});
 let timer;try{return await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error("App is still installing. Try again shortly.")),10000);})]);}finally{clearTimeout(timer);}
}
export async function currentSubscription(){
 if(!pushSupported())return null;
 try{
  if(Notification.permission!=="granted")return null;
  const sub=await (await registration()).pushManager.getSubscription();
  if(!sub||sub.expirationTime&&sub.expirationTime<=Date.now())return null;
  return (await db.pushRequest("push-device",{endpoint:sub.endpoint})).registered?sub:null;
 }catch{return null;}
}
function keyBytes(key){
 const padded=(key+"=".repeat((4-key.length%4)%4)).replace(/-/g,"+").replace(/_/g,"/");
 return Uint8Array.from(atob(padded),c=>c.charCodeAt(0));
}
export async function enablePush(){
 if(!pushSupported())throw new Error("Install Fairfield Half on your Home Screen to enable notifications.");
 // This call must occur directly in the button click, before any await.
 const permission=await Notification.requestPermission();
 if(permission!=="granted")throw new Error("Notifications are off. You can change this in iPhone Settings, or continue without them.");
 const config=await db.pushRequest("push-config");
 if(!config.configured)throw new Error("The app owner has not finished notification setup yet.");
 const reg=await registration(),key=keyBytes(config.publicKey);
 let sub=await reg.pushManager.getSubscription();
 if(sub&&(sub.expirationTime&&sub.expirationTime<=Date.now()||sub.options?.applicationServerKey&&String(new Uint8Array(sub.options.applicationServerKey))!==String(key))){await sub.unsubscribe();sub=null;}
 if(sub&&!(await db.pushRequest("push-device",{endpoint:sub.endpoint})).registered){await sub.unsubscribe();sub=null;}
 if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
 try{await db.pushRequest("push-register",{subscription:sub.toJSON()});}
 catch(e){if(/already registered/.test(e.message)){await sub.unsubscribe();throw new Error("Device subscription reset. Tap Enable notifications again.");}throw e;}
 return true;
}
export async function disableDevice(){
 const sub=pushSupported()?await (await registration()).pushManager.getSubscription():null;if(!sub)return;
 try{await db.pushRequest("push-remove",{endpoint:sub.endpoint});}
 finally{await sub.unsubscribe();}
}

export async function testPush(){
 const sub=await currentSubscription();
 if(!sub)throw new Error("Enable notifications on this device first.");
 await db.pushRequest("push-test",{endpoint:sub.endpoint});
}
