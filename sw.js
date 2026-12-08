// Mode 3D Sanal Tur — çevrimdışı önbellek (ağ öncelikli; ağ yoksa önbellekten)
const AD = 'mode3d-v1';
const DOSYALAR = ['./', 'index.html', 'ikon.svg', 'manifest.webmanifest', 'js/editor.js', 'js/viewer.js', 'js/store.js', 'js/zip.js',
  'oynatici/index.html', 'oynatici/oynatici.js', 'lib/three.module.js', 'lib/addons/webxr/VRButton.js', 'lib/LICENSE-three.txt'];
self.addEventListener('install', e => { e.waitUntil(caches.open(AD).then(c => c.addAll(DOSYALAR))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== AD).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.protocol === 'blob:') return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(AD).then(c => c.put(e.request, k)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
