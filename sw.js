const prefix = 'starter:' + self.registration.scope + ':phms-synth-v1:'
const version = prefix + '0.3.0-dev.2-10d6612fc505051b0828c17bdd105a7001dad431122c743e7869ead8376075b7'
const hashes = {"192.png": "c9f09c51aa2a15395000b1e839db9aaf401de6ba626e7f94787c9f99a92ce101", "512.png": "6681eaca766e56e52a9438db61b24ba223181290e51a0becf7b5016db59ee835", "PHMS-synthetic-data.json": "785a3926138c6fbfa89e6ab22bde502ae04ca767511a22b11500aef0467e7d26", "app.js": "731088c5b495df9ca44a146b65b864ea8680955e8f4d9ab5af6139575a97db32", "index.html": "58fa9f4c7611ebb5c4fd338349df0f67dfc4d15d7635f3b77fc0f5cf3eb248fe", "manifest.webmanifest": "aecfb2dd0afb4a36b1ef836b29bc7c89ad74dcb167b25c641a531f7e5ae6d248", "phms-rules-engine-v0.1.6.js": "f37a642080e8d889c2a8957f7958c9f4449598e667b3851b7fa2c9abb769575b", "phms-rules-v0.1.6.json": "dd35a7eddd79ce406e10cf5f94763f48db03620c67fd36bc2265ab3043aabb04", "style.css": "bfd77e8f0d0f7e64d7a86c3a9df06fede7acc1beaa613f826f75c8f3908c7b9c"}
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
