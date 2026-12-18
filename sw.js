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

var CACHE_NAME = "muscle-rank-v19";

/* キャッシュするファイル一覧（このフォルダのアプリ一式） */
var CACHE_FILES = [
  "./",
  "./index.html",
  "./style.css",
  "./data.js",
  "./app.js",
  "./manifest.json",
  "./body-front.webp",
  "./body-back.webp",
  "./body-front-mask.webp",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
];

/* インストール時：ファイル一式を先にキャッシュする */
self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      /* GitHub Pages は10分間HTTPキャッシュを許すため、古いファイルを
         掴まないよう cache:"reload" で必ず取り直す */
      return cache.addAll(CACHE_FILES.map(function (u) {
        return new Request(u, { cache: "reload" });
      }));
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

/* 通信時：
   HTML/JS/CSS は「ネット優先」（更新がすぐ届く。オフライン時はキャッシュ）
   画像は「キャッシュ優先」（重いので速さ優先） */
self.addEventListener("fetch", function (event) {
  if (event.request.method !== "GET") return;
  var url = event.request.url;
  var isCode = /\.(html|js|css|json)(\?|$)/.test(url) || url.endsWith("/");
  if (isCode) {
    event.respondWith(
      /* cache:"no-cache" で毎回サーバーに新しさを確認する。
         これがないと、ネット優先でもHTTPキャッシュの古い版が
         最大10分返ってきて「更新が反映されない」になる */
      fetch(event.request.url, { cache: "no-cache", credentials: "same-origin" }).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
        return res;
      }).catch(function () {
        return caches.match(event.request);
      })
    );
  } else {
    event.respondWith(
      caches.match(event.request).then(function (cached) {
        return cached || fetch(event.request);
      })
    );
  }
});
