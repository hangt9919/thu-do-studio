// Thử Đồ Studio — cache the app shell so it opens fast; generation always needs the network.
const V = "tds-v10";
const SHELL = ["./", "index.html", "style.css", "js/store.js", "js/gen.js", "js/render.js", "js/bg.js", "js/face.js", "js/app.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/apple-touch-icon.png", "models/models.json", "models/m1.jpg", "models/m2.jpg", "models/m3.jpg", "models/m4.jpg", "mp/selfie_segmenter.tflite", "mp/face_landmarker.task"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cl = r.clone(); caches.open(V).then(c => c.put(e.request, cl)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
