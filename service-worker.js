const CACHE_NAME = 'mahjong-ai-v104'; // 抜本ビジュアル刷新: 本格全自動卓3Dモデル(木目枠/金具/点棒トレイ/中央LED)・立体手牌トップキャップ・専用HUD＆エンブレムボタン
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './css/game-redesign.css',
  './assets/bg-home-luxury.jpg',
  './assets/avatars/player.png',
  './assets/avatars/player_riichi.png',
  './assets/avatars/player_agari.png',
  './assets/avatars/aoi.png', // M11: CPUアバター画像
  './assets/avatars/aoi_riichi.png',
  './assets/avatars/aoi_agari.png',
  './assets/avatars/ren.png', // M11: CPUアバター画像
  './assets/avatars/ren_riichi.png',
  './assets/avatars/ren_agari.png',
  './assets/avatars/ryoma.png', // M11: CPUアバター画像
  './assets/avatars/ryoma_riichi.png',
  './assets/avatars/ryoma_agari.png',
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
