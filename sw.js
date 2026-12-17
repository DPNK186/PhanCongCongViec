/**
 * sw.js
 * Service Worker cho ứng dụng PWA "Lịch Gác — ĐPNE03".
 * Cache toàn bộ tài nguyên tĩnh (Network-First với fallback Cache)
 * và hỗ trợ kích hoạt tức thời khi nhận thông điệp SKIP_WAITING.
 */
'use strict';

var CACHE_NAME = 'lich-gac-dpne03-v2.1.0';
var PRECACHE_URLS = [
  './',
  './index.html',
  './css/styles.css',
  './js/constants.js',
  './js/icons.js',
  './js/state.js',
  './js/personnel.js',
  './js/scheduler.js',
  './js/advisory.js',
  './js/tasks.js',
  './js/export.js',
  './js/crypto.js',
  './js/tokenStore.js',
  './js/sync.js',
  './js/ui.js',
  './js/pwa.js',
  './js/app.js',
  './manifest.json',
  './assets/icon.svg',
  './assets/favicon-32.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/apple-touch-icon.png',
  './assets/app-fuel-tracker.png',
  './assets/app-kqht-e103.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          return fetch(new Request(url, { cache: 'reload' })).then(function (res) {
            if (res && res.ok) return cache.put(url, res);
            return cache.add(url);
          }).catch(function () {
            return cache.add(url);
          });
        })
      );
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try {
    url = new URL(req.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req, { cache: 'no-cache' }).then(function (networkRes) {
      if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
        var resClone = networkRes.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(req, resClone);
        });
      }
      return networkRes;
    }).catch(function () {
      return caches.match(req).then(function (cached) {
        if (cached) return cached;
        if (req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return undefined;
      });
    })
  );
});
