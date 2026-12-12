/* ============================================================
   sw.js ― Service Worker（オフライン対応のための裏方）
   ------------------------------------------------------------
   役割は「アプリのファイル一式を端末にキャッシュして、
   2回目以降はオフラインでも開けるようにする」だけです。
   記録データは localStorage に入っていて、ここでは扱いません。

   ファイルを更新したのに古い画面が出る場合は、下の
   CACHE_NAME の数字を上げるとキャッシュが入れ替わります。
   ============================================================ */

"use strict";

var CACHE_NAME = "muscle-rank-v1";

/* キャッシュするファイル一覧（このフォルダのアプリ一式） */
var CACHE_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./data.js",
  "./app.js",
  "./manifest.json",
  "./assets/body-front.webp",
  "./assets/body-back.webp",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/apple-touch-icon.png",
];

/* インストール時：ファイル一式を先にキャッシュする */
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.addAll(CACHE_FILES);
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

/* 有効化時：古いバージョンのキャッシュを消す */
self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_NAME) return caches.delete(key);
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

/* 通信時：キャッシュにあればそれを返し、無ければネットへ取りに行く（単純なキャッシュ優先） */
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request).then(function (cached) {
      return cached || fetch(event.request);
    })
  );
});
