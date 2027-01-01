const CACHE = "fairfield-shell-v13";
const ASSETS = ["./", "./index.html", "./style.css", "./app.js", "./updates.js", "./release.js", "./model.js", "./backend.js", "./config.js", "./privacy.html", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"];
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

