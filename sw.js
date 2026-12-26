/* 離線快取：優先連線取得最新檔案，沒網路時改用快取。更新檔案後請調高 CACHE 版本號。 */
var CACHE = 'church-attendance-v7';
var FILES = [
  './', 'index.html', 'manifest.json', 'css/style.css',
  'js/icons.js', 'js/seed-data.js', 'js/qr.js', 'js/app.js',
  'js/vendor/qrcode.js', 'js/vendor/jsQR.js',
  'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (res) {
    var copy = res.clone();
    caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
    return res;
  }).catch(function () { return caches.match(e.request); }));
});
