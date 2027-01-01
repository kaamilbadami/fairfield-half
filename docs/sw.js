const CACHE = "fairfield-shell-v14";
const ASSETS = ["./", "./index.html", "./style.css", "./app.js", "./updates.js", "./push.js", "./release.js", "./model.js", "./backend.js", "./config.js", "./privacy.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k=>k.startsWith("fairfield-shell-")&&k!==CACHE).map(k=>caches.delete(k))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if(e.request.method!=="GET" || url.origin!==location.origin || url.searchParams.has("ff-update")) return;
  e.respondWith(fetch(e.request,{cache:"no-cache"}).then(response=>{
    if(response.ok && (e.request.mode==="navigate" || ASSETS.some(a=>new URL(a,self.registration.scope).pathname===url.pathname))){
      const copy=response.clone(); caches.open(CACHE).then(c=>c.put(e.request,copy));
    }
    return response;
  }).catch(async()=> (await caches.match(e.request)) || (e.request.mode==="navigate" ? await caches.match("./") : undefined) || new Response("Offline",{status:503})));
});


self.addEventListener("push",e=>{
 let p={};try{p=e.data?.json()||{};}catch{}
 const week=/^\d{4}-\d{2}-\d{2}$/.test(p.week||"")?p.week:null;
 e.waitUntil(self.registration.showNotification(typeof p.title==="string"?p.title:"Fairfield Half",{
  body:typeof p.body==="string"?p.body:"Open Fairfield Half to check your training.",
  icon:"./icon-192.png",tag:typeof p.tag==="string"?p.tag:"fairfield-reminder",data:{week}
 }));
});
self.addEventListener("notificationclick",e=>{
 e.notification.close();
 const url=new URL("./",self.registration.scope);
 if(/^\d{4}-\d{2}-\d{2}$/.test(e.notification.data?.week||""))url.searchParams.set("week",e.notification.data.week);
 e.waitUntil((async()=>{
  const clients=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const existing=clients.find(c=>c.url.startsWith(self.registration.scope));
  if(existing){await existing.focus();if(existing.url!==url.href)await existing.navigate(url.href);}
  else await self.clients.openWindow(url.href);
 })());
});
