const CACHE_NAME = 'mahjong-ai-v102'; // 有料級品質アップ(Day1-14): 3D疑似影/筆文字/2D手牌ベベル/カットイン/漆金箔UI/打牌音重厚化/スジ・壁AI強化
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './css/game-redesign.css',
  './assets/bg-home-luxury.jpg',
  './assets/avatars/player.png',
  './assets/avatars/aoi.png', // M11: CPUアバター画像
  './assets/avatars/ren.png', // M11: CPUアバター画像
  './assets/avatars/ryoma.png', // M11: CPUアバター画像
  './js/tiles.js',
  './js/shanten.js',
  './js/score.js',
  './js/ocr.js',
  './js/sfx.js',
  './js/bgm.js',
  './js/voices.js', // M10: ボイス再生基盤 (音声ファイル自体はキャッシュ対象外。置かれてから実行時キャッシュで拾う)
  './js/kifu.js',
  './js/vendor/three.min.js',
  './js/table3d.js',
  './js/game.js',
  './js/app.js',
  './js/tv-remote.js',
  './js/sw-update.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  // GET 以外はキャッシュ対象外 (そのままネットワークへ)
  if (request.method !== 'GET') return;

  event.respondWith(
    fetch(request).then((response) => {
      const isSameOrigin = new URL(request.url).origin === self.location.origin;
      if (response && response.status === 200 && isSameOrigin) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request))
  );
});
