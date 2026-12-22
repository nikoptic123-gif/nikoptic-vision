// Nikoptic Lens Demo – keeps the app on the device so it opens fast on slow connections.
const V='nik-v14',CORE=['./','index.html','a/manrope.woff2','a/icon.webp','a/wordmark.webp','a/ov.webp','a/mask.png','a/appicon.png','a/vazir.woff2'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin||r.headers.has('range'))return;
  if(r.mode==='navigate'){ // page: try the network briefly for updates, else the saved copy
    e.respondWith(Promise.race([fetch(r).then(res=>{const c=res.clone();caches.open(V).then(x=>x.put('index.html',c));return res}),new Promise((_,j)=>setTimeout(j,4000))]).catch(()=>caches.match('index.html')));return}
  e.respondWith(caches.match(r).then(h=>h||fetch(r).then(res=>{if(res.ok&&!u.pathname.endsWith('.mp4')){const c=res.clone();caches.open(V).then(x=>x.put(r,c))}return res})));
});
