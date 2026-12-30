const prefix = 'starter:' + self.registration.scope + ':phms-synth-v1:'
const version = prefix + '0.3.0-dev.1-a8c11597d0bdc35a1d1ab04824473ec86bc351f7aabcd8e49cf12668088b01db'
const hashes = {"192.png": "c9f09c51aa2a15395000b1e839db9aaf401de6ba626e7f94787c9f99a92ce101", "512.png": "6681eaca766e56e52a9438db61b24ba223181290e51a0becf7b5016db59ee835", "PHMS-synthetic-data.json": "785a3926138c6fbfa89e6ab22bde502ae04ca767511a22b11500aef0467e7d26", "app.js": "622a2a77c430baaa688d522a488ad45466b75af07cae9b7065e13fa4c09edc3c", "index.html": "2660f70e19df54e797f07100faed6f2090624a5f17b3e6a30712140a26c745f1", "manifest.webmanifest": "c1a207cd295807b9d5fca6cddc511e025d9c7cc0986c56a7b41c9e74f9af8f10", "phms-rules-engine-v0.1.6.js": "f37a642080e8d889c2a8957f7958c9f4449598e667b3851b7fa2c9abb769575b", "phms-rules-v0.1.6.json": "dd35a7eddd79ce406e10cf5f94763f48db03620c67fd36bc2265ab3043aabb04", "style.css": "bfd77e8f0d0f7e64d7a86c3a9df06fede7acc1beaa613f826f75c8f3908c7b9c"}
const urls = Object.keys(hashes).map(path=>new URL(path,self.registration.scope).href)
self.oninstall = e => e.waitUntil((async()=>{
  const entries = await Promise.all(urls.map(async url=>{
    const response = await fetch(url,{cache:'reload',redirect:'error',credentials:'omit'})
    if (!response.ok) throw Error('Missing asset')
    const bytes = await response.clone().arrayBuffer()
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      n=>n.toString(16).padStart(2,'0')).join('')
    const path = url.slice(self.registration.scope.length)
    if (hash!==hashes[path]) throw Error('Mixed versions')
    return [url,response]
  }))
  const cache = await caches.open(version)
  await Promise.all(entries.map(([url,response])=>cache.put(url,response)))
})())
self.onactivate = e => e.waitUntil((async () => {
  for (const key of await caches.keys())
    if (key.startsWith(prefix) && key !== version) await caches.delete(key)
  await clients.claim()
})())
self.onfetch = e => {
  const req = e.request
  if (req.method !== 'GET' || !urls.includes(req.url)) {
    e.respondWith(Response.error())
    return
  }
  e.respondWith(caches.open(version).then(async c => await c.match(req) || Response.error()))
}
