/* ============================================================
   app.js ― アプリの動きと計算を書いたファイル
   ------------------------------------------------------------
   このファイルの役割:
     ・記録の保存・読み込み（localStorage、キーは v1 と互換）
     ・RP（ランクポイント）の計算とランク判定（v1 から流用）
     ・ホームの全身マップ（画像＋タップ領域＋選択ハイライト）
     ・記録フォーム（入力中のライブRP表示つき）
     ・道標（ベンチの推定1RMと挑戦ライン）と称号の判定
   数字の設定（閾値・色・種目・称号の定義など）は data.js に
   まとめてあります。バランス調整はそちらで。
   ============================================================ */

"use strict";

/* ================================================================
   1. データの読み書き（v1とそのまま互換）
   記録とカスタム種目は、ブラウザの localStorage（端末内保存）に
   入っています。サーバーには送りません。
   ================================================================ */
function loadRecords() {
  try {
    return JSON.parse(localStorage.getItem(CONFIG.STORAGE_RECORDS_KEY)) || [];
  } catch (e) {
    return []; // 保存データが壊れていたら空から始める
  }
}
function saveRecords(records) {
  localStorage.setItem(CONFIG.STORAGE_RECORDS_KEY, JSON.stringify(records));
}
function loadCustomExercises() {
  try {
    return JSON.parse(localStorage.getItem(CONFIG.STORAGE_CUSTOM_KEY)) || [];
  } catch (e) {
    return [];
  }
}
function saveCustomExercises(list) {
  localStorage.setItem(CONFIG.STORAGE_CUSTOM_KEY, JSON.stringify(list));
}

/* 初期種目＋カスタム種目を合わせた「使える種目すべて」 */
function getAllExercises() {
  return INITIAL_EXERCISES.concat(loadCustomExercises());
}
function exerciseById(id) {
  return getAllExercises().find(function (ex) { return ex.id === id; });
}
function partName(partId) {
  const part = PARTS.find(function (p) { return p.id === partId; });
  return part ? part.name : partId;
}
/* 種別の日本語ラベル（画面表示用） */
const TYPE_LABELS = { weight: "重量系", bodyweight: "自重系", time: "時間系" };

/* ================================================================
   2. RP計算（v1から流用）
   基本：RP = 総ボリューム（重量 × 回数 × セット数）
   ・自己ベスト更新 → その記録のRP × CONFIG.PB_BONUS（仮置き1.25）
   ・6セット目以降の分 → 効率 × CONFIG.OVER_SET_EFFICIENCY（仮置き0.5）
   ・時間系（プランク等）→ 秒数×セット × (100RP/60秒) で換算（仮置き）
   ================================================================ */
function calcRP(exercise, weight, reps, sets, recordsBefore) {
  let rawVolume; // 自己ベスト比較に使う「素の総量」
  let rp;

  if (exercise.type === "time") {
    // 時間系：重量は使わず、回数欄の「秒数」で計算する
    rawVolume = reps * sets; // 合計秒数
    rp = rawVolume * (CONFIG.TIME_RP_PER_60SEC / 60);
  } else {
    // 自重系で重量が空欄なら、設定の体重で計算する
    const w = weight > 0 ? weight : (exercise.type === "bodyweight" ? CONFIG.DEFAULT_BODYWEIGHT_KG : 0);
    rawVolume = w * reps * sets;
    // セット効率：最初の FULL_SETS セットは通常、それ以降は効率ダウン
    const fullSets = Math.min(sets, CONFIG.FULL_SETS);
    const overSets = Math.max(sets - CONFIG.FULL_SETS, 0);
    rp = w * reps * fullSets + w * reps * overSets * CONFIG.OVER_SET_EFFICIENCY;
  }

  // 自己ベスト判定：同種目の過去記録の最大ボリュームを超えたらボーナス
  const prevVolumes = recordsBefore
    .filter(function (r) { return r.exerciseId === exercise.id; })
    .map(function (r) { return r.volume; });
  const isPB = prevVolumes.length > 0 && rawVolume > Math.max.apply(null, prevVolumes);
  if (isPB) rp = rp * CONFIG.PB_BONUS;

  return { volume: rawVolume, rp: Math.round(rp), isPB: isPB };
}

/* ================================================================
   3. ランク判定（v1から流用）
   ある部位の「累計RP」から現在のランクを決めます。
   加速モード中は閾値を CONFIG.ACCEL_DIVISOR で割ります（data.js参照）。
   ================================================================ */

/* ================================================================
   シーズン制：4週間（28日）でランクと身体の色をリセット。
   過去シーズンの到達ランクは履歴として見返せる。
   ================================================================ */
const SEASON_ANCHOR = new Date(2025, 0, 6).getTime(); /* 起点（月曜） */
const SEASON_MS = 28 * 86400000;
function seasonIndexOf(date) {
  return Math.floor((date.getTime() - SEASON_ANCHOR) / SEASON_MS);
}
function currentSeason() {
  const now = new Date();
  const idx = seasonIndexOf(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
  const start = new Date(SEASON_ANCHOR + idx * SEASON_MS);
  const end = new Date(SEASON_ANCHOR + (idx + 1) * SEASON_MS);
  const daysLeft = Math.ceil((end - now) / 86400000);
  return { idx: idx, start: start, end: end, daysLeft: daysLeft };
}
function recordSeason(r) {
  const d = recordDay(r);
  if (!d) return -1;
  return seasonIndexOf(new Date(d.y, d.mo - 1, d.d));
}
/* 指定シーズン・部位のランク（履歴表示用） */
function rankInSeason(partId, records, seasonIdx) {
  const rs = records.filter(function (r) { return r.part === partId && recordSeason(r) === seasonIdx; });
  if (!rs.length) return { index: -1, name: "未記録", tier: "none" };
  const total = rs.reduce(function (s, r) { return s + r.rp; }, 0);
  let index = 0;
  RANKS.forEach(function (rank, i) { if (total >= thresholdOf(rank)) index = i; });
  return { index: index, name: RANKS[index].name, tier: RANKS[index].tier };
}
function renderSeason(records) {
  const cur = currentSeason();
  const fmt = function (d) { return (d.getMonth() + 1) + "/" + d.getDate(); };
  document.getElementById("season-now").textContent =
    "プレシーズン（" + fmt(cur.start) + "〜" + fmt(new Date(cur.end - 86400000)) + "）残り " + cur.daysLeft + " 日";
  const fill = function (elId, picker) {
    const el = document.getElementById(elId);
    el.innerHTML = "";
    PARTS.forEach(function (part) {
      const info = picker(part.id);
      const li = document.createElement("li");
      li.innerHTML = "<span>" + part.name + '</span><b style="color:' + TIER_COLORS[info.tier] + '">' + info.name + "</b>";
      el.appendChild(li);
    });
  };
  fill("season-prev", function (pid) { return rankInSeason(pid, records, cur.idx - 1); });
  fill("season-best", function (pid) {
    let best = { index: -1, name: "未記録", tier: "none" };
    const seasons = {};
    records.forEach(function (r) { seasons[recordSeason(r)] = true; });
    Object.keys(seasons).forEach(function (s) {
      const info = rankInSeason(pid, records, +s);
      if (info.index > best.index) best = info;
    });
    return best;
  });
}

function thresholdOf(rank) {
  return CONFIG.ACCEL_MODE ? Math.floor(rank.min / CONFIG.ACCEL_DIVISOR) : rank.min;
}
function partTotalRP(partId, records) {
  const cur = currentSeason().idx;
  return records
    .filter(function (r) { return r.part === partId && recordSeason(r) === cur; })
    .reduce(function (sum, r) { return sum + r.rp; }, 0);
}
function rankForPart(partId, records) {
  const total = partTotalRP(partId, records);
  const hasRecord = records.some(function (r) { return r.part === partId && recordSeason(r) === currentSeason().idx; });

  if (!hasRecord) {
    // 記録が1件もない部位は「未記録」としてグレー表示
    return { index: -1, name: "未記録", tier: "none", total: total, next: RANKS[0], remaining: thresholdOf(RANKS[0]), progress: 0 };
  }
  // 到達している一番上のランクを探す
  let index = 0;
  RANKS.forEach(function (rank, i) {
    if (total >= thresholdOf(rank)) index = i;
  });
  const current = RANKS[index];
  const next = RANKS[index + 1] || null;
  let remaining = 0;
  let progress = 1;
  if (next) {
    remaining = thresholdOf(next) - total;
    const span = thresholdOf(next) - thresholdOf(current);
    progress = span > 0 ? (total - thresholdOf(current)) / span : 1;
  }
  return { index: index, name: current.name, tier: current.tier, total: total, next: next, remaining: remaining, progress: progress };
}

/* ================================================================
   4. ホーム画面（全身マップ＋部位チップ＋詳細パネル）
   マップは画像なので部位ごとの色は変わりません。代わりに、
   選択した部位に「その部位のランク色の光る輪（ハイライト）」を
   重ねて、現状が分かるようにしています。
   ================================================================ */
let selectedPart = null;   // ホームで選択中の部位
let currentSide = "front"; // 表示中の面（"front" | "back"）

/* 褒めの一言：記録の状態に合わせて文面を変える */
function renderPraise(records) {
  const el = document.getElementById("praise");
  if (records.length === 0) {
    el.textContent = "筋肉が待ってます。まずは1回、記録してみよう。";
    return;
  }
  const lastId = Math.max.apply(null, records.map(function (r) { return r.id; }));
  const daysSince = (Date.now() - lastId) / (24 * 60 * 60 * 1000);
  if (daysSince >= 7) {
    el.textContent = "おかえり！久しぶりの記録、筋肉たちも待ってました。";
    return;
  }
  // いちばん育っている部位を褒める
  let best = null;
  PARTS.forEach(function (part) {
    const info = rankForPart(part.id, records);
    if (info.index >= 0 && (!best || info.index > best.info.index)) best = { part: part, info: info };
  });
  el.textContent = best
    ? "いい調子！" + best.part.name + "が「" + best.info.name + "」に育ってます。この調子で育てよう。"
    : "記録ありがとう。ここから育成スタートです。";
}

/* タップ領域を今の面に合わせて作り直す（位置は data.js の MAP_POSITIONS） */
function buildZones() {
  const front = document.getElementById("zones-front");
  const back = document.getElementById("zones-back");
  front.innerHTML = "";
  back.innerHTML = "";
  [["front", front], ["back", back]].forEach(function (pair) {
    const side = pair[0];
    const box = pair[1];
    MAP_SIDE_PARTS[side].forEach(function (key) {
      const p = (MAP_POSITIONS[key] || {})[side];
      if (!p) return;
      const b = document.createElement("button");
      b.className = "zone";
      b.type = "button";
      b.style.left = p[0] + "%";
      b.style.top = (p[1] * 1.25) + "%"; /* 下部クロップ分を補正 */
      b.style.width = p[2] + "%";
      b.style.height = (p[3] * 1.25) + "%";
      b.setAttribute("aria-label", partName(key));
      b.addEventListener("click", function () { selectPart(key); });
      box.appendChild(b);
    });
  });
  front.style.display = currentSide === "front" ? "" : "none";
  back.style.display = currentSide === "back" ? "" : "none";
}

/* 部位チップ（全7部位：部位名＋今のランク）を並べる */
function buildChips(records) {
  const chipsEl = document.getElementById("chips");
  chipsEl.innerHTML = "";
  PARTS.forEach(function (part) {
    const info = rankForPart(part.id, records);
    const b = document.createElement("button");
    b.className = "chip" + (part.id === selectedPart ? " selected" : "");
    b.type = "button";
    b.dataset.part = part.id;
    b.innerHTML = part.name + " <b style=\"color:" + TIER_COLORS[info.tier] + "\">" + info.name + "</b><small class=\"chip-last\">" + lastTrainedLabel(part.id, records) + "</small>";
    b.addEventListener("click", function () {
      /* 今の面に無い部位（背中など）を選んだら、見える面へ自動で回す */
      const pos = MAP_POSITIONS[part.id] || {};
      if (!pos[currentSide] && pos[currentSide === "front" ? "back" : "front"]) {
        setSide(currentSide === "front" ? "back" : "front");
        setTimeout(function () { selectPart(part.id); }, 330);
      } else {
        selectPart(part.id);
      }
    });
    chipsEl.appendChild(b);
  });
}



/* ================================================================
   身体の塗り替え：部位ごとに色分けされた「型」の絵を読み、
   各部位をユーザーのランク色に置き換えて描く。
   型の色→部位：赤=胸/背中、緑=肩、青=二頭/三頭、黄=体幹、紫=脚
   ================================================================ */
const maskImages = {};
function loadMask(side) {
  if (maskImages[side]) return Promise.resolve(maskImages[side]);
  return new Promise(function (resolve) {
    const img = new Image();
    img.onload = function () { maskImages[side] = img; resolve(img); };
    img.onerror = function () {
      /* 型が無い面は従来の絵をそのまま使う */
      const fb = new Image();
      fb.onload = function () { maskImages[side] = fb; resolve(fb); };
      fb.onerror = function () { resolve(null); };
      fb.src = side === "front" ? "body-front.webp" : "body-back.webp";
    };
    img.src = side === "front" ? "body-front-mask.webp" : "body-back-mask.webp";
  });
}
function hexRGB(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
async function drawBody() {
  const side = currentSide;
  const img = await loadMask(side);
  if (!img || side !== currentSide) return;
  const cv = document.getElementById("body-canvas");
  const ctx = cv.getContext("2d");
  ctx.drawImage(img, 0, 0, cv.width, cv.height);
  if (!img.src.includes("mask")) return; /* 型が無い面は塗り替えなし */
  const records = loadRecords();
  const partColor = {};
  const map = side === "front"
    ? { red: "chest", green: "shoulder", blue: "biceps", yellow: "core", purple: "legs" }
    : { red: "back", green: "shoulder", blue: "triceps", yellow: "core", purple: "legs" };
  Object.keys(map).forEach(function (k) {
    partColor[k] = hexRGB(TIER_COLORS[rankForPart(map[k], records).tier]);
  });
  const data = ctx.getImageData(0, 0, cv.width, cv.height);
  const d = data.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx < 40 || mx - mn < 35) continue;
    let hue;
    if (mx === r) hue = ((g - b) / (mx - mn)) % 6;
    else if (mx === g) hue = (b - r) / (mx - mn) + 2;
    else hue = (r - g) / (mx - mn) + 4;
    hue *= 60; if (hue < 0) hue += 360;
    let key = null;
    if (hue < 18 || hue > 345) key = "red";
    else if (hue < 70) key = "yellow";
    else if (hue < 170) key = "green";
    else if (hue < 265) key = "blue";
    else key = "purple";
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const f = Math.min(1.6, lum * 2.2);
    const tc = partColor[key];
    d[i] = Math.min(255, tc[0] * f);
    d[i + 1] = Math.min(255, tc[1] * f);
    d[i + 2] = Math.min(255, tc[2] * f);
  }
  ctx.putImageData(data, 0, 0);
}

/* 部位ごとの常時発光：ランク色の光を絵の上に重ねて、
   得意・苦手な部位が一目で分かるようにする */
const TIER_GLOW = { none: 0, bronze: 0.38, silver: 0.45, gold: 0.55, platinum: 0.6, diamond: 0.68, master: 0.8 };
function buildGlows(records) {
  const box = document.getElementById("glows");
  box.innerHTML = "";
  MAP_SIDE_PARTS[currentSide].forEach(function (key) {
    const p = (MAP_POSITIONS[key] || {})[currentSide];
    if (!p) return;
    const info = rankForPart(key, records || loadRecords());
    const op = TIER_GLOW[info.tier] || 0;
    if (!op) return; /* 未記録は光らない＝苦手が分かる */
    const d = document.createElement("div");
    d.className = "part-glow";
    d.style.left = p[0] + "%";
    d.style.top = (p[1] * 1.25) + "%";
    d.style.width = p[2] + "%";
    d.style.height = (p[3] * 1.25) + "%";
    d.style.background = "radial-gradient(ellipse at center, " + TIER_COLORS[info.tier] + " 0%, transparent 70%)";
    d.style.opacity = op;
    box.appendChild(d);
  });
}

/* ハイライト（ランク色の光る輪）を選択中の部位・今の面に合わせて出す */
function showHighlight(records) {
  const hl = document.getElementById("highlight");
  if (!selectedPart) { hl.style.display = "none"; return; }
  const p = (MAP_POSITIONS[selectedPart] || {})[currentSide];
  if (!p) { hl.style.display = "none"; return; }
  const info = rankForPart(selectedPart, records || loadRecords());
  hl.style.left = p[0] + "%";
  hl.style.top = (p[1] * 1.25) + "%";
  hl.style.width = p[2] + "%";
  hl.style.height = (p[3] * 1.25) + "%";
  hl.style.setProperty("--hl", TIER_COLORS[info.tier]);
  hl.style.display = "block";
}

/* 部位を選んだとき：詳細パネルにランクと「次まであと何RPか」を出す */
function selectPart(partId) {
  selectedPart = partId;
  const records = loadRecords();
  const info = rankForPart(partId, records);

  document.getElementById("d-name").textContent = partName(partId);
  const rankEl = document.getElementById("d-rank");
  rankEl.textContent = info.name + "（累計 " + info.total.toLocaleString() + " RP）";
  rankEl.className = "rank" + (info.index === -1 ? " plain" : "");
  rankEl.style.color = info.index === -1 ? "" : TIER_COLORS[info.tier];
  document.getElementById("d-bar").style.width = Math.round(info.progress * 100) + "%";
  document.getElementById("d-next").textContent = (daysSincePart(partId, records) === null ? "" : "前回：" + lastTrainedLabel(partId, records) + "　") + (info.index === -1
    ? "まだ記録がありません。記録すると「ブロンズIII」から始まります。"
    : (info.next
      ? "次のランク「" + info.next.name + "」まで あと " + info.remaining.toLocaleString() + " RP"
      : "最高ランクに到達しています。"));
  document.getElementById("d-record").disabled = false;

  buildChips(records);
  showHighlight(records);
}

/* ホーム全体の描き直し */
function renderHome() {
  const records = loadRecords();
  renderPraise(records);
  buildChips(records);
  buildZones();
  drawBody();
  renderSeason(records);

  // 全部位のランク一覧
  const list = document.getElementById("rank-list");
  list.innerHTML = "";
  PARTS.forEach(function (part) {
    const info = rankForPart(part.id, records);
    const li = document.createElement("li");
    li.innerHTML =
      '<span class="rank-dot" style="background:' + TIER_COLORS[info.tier] + '"></span>' +
      "<span>" + part.name + "</span>" +
      '<span class="rank-rp">' + info.total.toLocaleString() + " RP</span>" +
      '<span class="rank-name">' + info.name + "</span>";
    li.addEventListener("click", function () {
      const pos = MAP_POSITIONS[part.id] || {};
      if (!pos[currentSide] && pos[currentSide === "front" ? "back" : "front"]) {
        setSide(currentSide === "front" ? "back" : "front");
        setTimeout(function () { selectPart(part.id); }, 330);
      } else {
        selectPart(part.id);
      }
    });
    list.appendChild(li);
  });

  if (selectedPart) selectPart(selectedPart);
  else showHighlight(records);
}

/* 前面／背面の切り替え（回転アニメーション付き） */
function setSide(side) {
  if (side === currentSide) return;
  const stage = document.getElementById("stage");
  stage.classList.add("flipping");
  setTimeout(function () {
    currentSide = side;
    drawBody();
    document.getElementById("tab-front").classList.toggle("active", side === "front");
    document.getElementById("tab-back").classList.toggle("active", side === "back");
    buildZones();
    showHighlight();
    stage.classList.remove("flipping");
  }, 300);
}

/* ================================================================
   5. 道標（ベンチプレスの推定1RMと挑戦ライン）
   推定1RMは Epley式： 重量 × (1 + 回数/30)（1回のときは重量そのまま）。
   「挑戦ライン」は、目標の1RMに届く筋力を「近い重量で何回できるか」
   に逆算したものです： 必要回数 = 30 × (目標 ÷ 重量 − 1)。
   ================================================================ */
function estimate1RM(weight, reps) {
  if (!weight || weight <= 0 || !reps || reps <= 0) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

/* ベンチのベスト記録（推定1RMが最大のもの）を返す。無ければ null */
function bestBench(records) {
  let best = null;
  records
    .filter(function (r) { return r.exerciseId === ROADMAP.exerciseId && r.weight > 0 && r.reps > 0; })
    .forEach(function (r) {
      const rows = r.setsDetail && r.setsDetail.length ? r.setsDetail : [{ weight: r.weight, reps: r.reps }];
      rows.forEach(function (s) {
        const est = estimate1RM(s.weight, s.reps);
        if (!best || est > best.est) {
          best = { record: { weight: s.weight, reps: s.reps }, est: est };
        }
      });
    });
  return best;
}

/* 2.5kg刻みに丸める（プレートの刻みに合わせる） */
function roundToPlate(w) {
  return Math.round(w / 2.5) * 2.5;
}

/* 目標に対する「挑戦ライン」の文を作る */
function challengeLine(target, bestWeight) {
  // 候補の重量：今のベスト重量 → 目標の9割 → 8割 → 7割（近い順）
  const candidates = [];
  if (bestWeight > 0 && bestWeight < target) candidates.push(bestWeight);
  [0.9, 0.8, 0.7].forEach(function (ratio) {
    const w = roundToPlate(target * ratio);
    if (w > 0 && w < target && candidates.indexOf(w) === -1) candidates.push(w);
  });
  for (let i = 0; i < candidates.length; i++) {
    const w = candidates[i];
    const reps = 30 * (target / w - 1); // Epley式の逆算
    if (reps >= 1 && reps <= 12) {
      const frac = reps - Math.floor(reps);
      let repsText;
      if (frac <= 0.05) repsText = Math.round(reps) + "回";
      else if (frac <= 0.5) repsText = Math.floor(reps) + "〜" + Math.ceil(reps) + "回";
      else repsText = Math.ceil(reps) + "回";
      return "挑戦ライン：" + w + "kg × " + repsText;
    }
  }
  return "挑戦ライン：あと少し。近い重量で回数を伸ばそう";
}

function renderRoadmap() {
  const records = loadRecords();
  const body = document.getElementById("roadmap-body");
  const best = bestBench(records);

  if (!best) {
    // ベンチの記録が無い人向けの案内（道標は記録から作られる）
    body.innerHTML =
      '<p class="now">まずベンチプレスを記録すると、あなたの今の実力から計算した道標がここに出ます。</p>';
    return;
  }

  const r = best.record;
  const estText = Math.round(best.est * 10) / 10;
  let html = '<p class="now">あなたの現在：' + r.weight + "kg × " + r.reps + "回 → 推定1RM 約" +
    estText + "kg（Epley式）。道標はこの実力から自動計算されます。</p>";
  html += '<ul class="steps">';

  // 到達済みの目安として、ベスト記録の重量そのものも一段目に出す
  html += '<li class="done"><span class="dot"></span><span class="kg">' + r.weight +
    'kg</span><span class="todo">到達済み ✓（現在のベスト）</span></li>';

  ROADMAP.targets.forEach(function (target, i) {
    const isLast = i === ROADMAP.targets.length - 1;
    if (best.est >= target) {
      html += '<li class="done"><span class="dot"></span><span class="kg">' + target +
        'kg</span><span class="todo">到達済み ✓</span>' +
        (isLast ? '<span class="prize">🏆 称号「' + ROADMAP.finalTitle + "」解放！</span>" : "") + "</li>";
    } else {
      html += '<li' + (isLast ? ' class="goal"' : "") + '><span class="dot"></span><span class="kg">' +
        target + 'kg</span><span class="todo">' + challengeLine(target, r.weight) + "</span>" +
        (isLast ? '<span class="prize">🏆 称号「' + ROADMAP.finalTitle + "」</span>" : "") + "</li>";
    }
  });

  html += "</ul>";
  body.innerHTML = html;
}

/* ================================================================
   6. 称号（記録データから判定できるものだけ）
   定義は data.js の TITLES。ここは「解放されているか」の判定です。
   ================================================================ */
function titleUnlocked(titleId, records) {
  switch (titleId) {
    case "first-record":
      return records.length >= 1;
    case "records-10":
      return records.length >= 10;
    case "all-parts":
      return PARTS.every(function (p) {
        return records.some(function (r) { return r.part === p.id; });
      });
    case "pb-update":
      return records.some(function (r) { return r.isPB; });
    case "comeback": {
      // 記録の時刻（id = ミリ秒のタイムスタンプ）で並べ、7日以上の間隔があるか
      const sorted = records.slice().sort(function (a, b) { return a.id - b.id; });
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].id - sorted[i - 1].id >= 7 * 24 * 60 * 60 * 1000) return true;
      }
      return false;
    }
    case "gold-part": {
      // ゴールド帯（RANKS のゴールドIII以降）に届いた部位があるか
      const goldIndex = RANKS.findIndex(function (rank) { return rank.tier === "gold"; });
      return PARTS.some(function (p) { return rankForPart(p.id, records).index >= goldIndex; });
    }
    case "bench-100": {
      const best = bestBench(records);
      return !!best && best.est >= 100;
    }
    default:
      return false;
  }
}

function renderTitles() {
  const records = loadRecords();
  const list = document.getElementById("title-list");
  list.innerHTML = "";
  TITLES.forEach(function (title) {
    const unlocked = titleUnlocked(title.id, records);
    const li = document.createElement("li");
    if (!unlocked) li.className = "locked";
    li.innerHTML =
      '<span class="title-badge">' + (unlocked ? "🏆" : "🔒") + "</span>" +
      '<span><span class="title-name">' + title.name + "</span>" +
      '<span class="title-desc" style="display:block">' + title.desc + "</span></span>" +
      (unlocked ? '<span class="prize" style="margin-left:auto;color:#ffd54f;font-size:12px">解放済み</span>' : "");
    list.appendChild(li);
  });
}

/* ================================================================
   7. 履歴（v1から流用）
   ================================================================ */

/* 記録の日付文字列（"2026/12/13 23:05"）から日付だけを取り出す */
function recordDay(r) {
  const m = String(r.date).match(/(\d{4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], key: m[1] + "/" + m[2] + "/" + m[3] };
}
/* その部位を最後に鍛えたのが何日前か（今日=0）。記録なしは null */
function daysSincePart(partId, records) {
  let latest = null;
  records.forEach(function (r) {
    if (r.part !== partId) return;
    const day = recordDay(r);
    if (!day) return;
    const t = new Date(day.y, day.mo - 1, day.d).getTime();
    if (latest === null || t > latest) latest = t;
  });
  if (latest === null) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((today - latest) / 86400000);
}
function lastTrainedLabel(partId, records) {
  const n = daysSincePart(partId, records);
  if (n === null) return "未記録";
  if (n === 0) return "今日";
  if (n === 1) return "昨日";
  return n + "日前";
}
/* カレンダーで表示中の月（最初は今月） */
let calCursor = (function () { const n = new Date(); return { y: n.getFullYear(), mo: n.getMonth() + 1 }; })();
function renderCalendar(records) {
  const days = {};
  records.forEach(function (r) { const d = recordDay(r); if (d) days[d.key] = true; });
  const y = calCursor.y, mo = calCursor.mo;
  document.getElementById("cal-title").textContent = y + "年" + mo + "月";
  const first = new Date(y, mo - 1, 1);
  const lastDate = new Date(y, mo, 0).getDate();
  let count = 0, html = "";
  ["日","月","火","水","木","金","土"].forEach(function (w) { html += '<span class="cal-w">' + w + "</span>"; });
  for (let i = 0; i < first.getDay(); i++) html += "<span></span>";
  const now = new Date();
  for (let d = 1; d <= lastDate; d++) {
    const key = y + "/" + mo + "/" + d;
    const trained = !!days[key];
    if (trained) count++;
    const isToday = now.getFullYear() === y && now.getMonth() + 1 === mo && now.getDate() === d;
    html += '<span class="cal-d' + (trained ? " trained" : "") + (isToday ? " today" : "") + '">' + d + "</span>";
  }
  document.getElementById("cal-grid").innerHTML = html;
  document.getElementById("cal-count").textContent = "この月は " + count + " 日トレーニングしました";
}

function renderHistory() {
  const records = loadRecords().slice().sort(function (a, b) { return b.id - a.id; });
  const list = document.getElementById("history-list");
  list.innerHTML = "";
  document.getElementById("history-empty").style.display = records.length ? "none" : "block";
  renderCalendar(records);

  /* 日ごとにまとめて見出し（その日の合計RP）を付ける */
  const dayTotals = {};
  records.forEach(function (r) {
    const d = recordDay(r);
    const key = d ? d.key : "不明";
    dayTotals[key] = (dayTotals[key] || 0) + r.rp;
  });
  let lastKey = null;
  records.forEach(function (r) {
    const d = recordDay(r);
    const key = d ? d.key : "不明";
    if (key !== lastKey) {
      lastKey = key;
      const head = document.createElement("li");
      head.className = "history-day";
      head.textContent = key + "　合計 +" + dayTotals[key].toLocaleString() + " RP";
      list.appendChild(head);
    }
    const ex = exerciseById(r.exerciseId);
    const exName = ex ? ex.name : r.exerciseName;
    const li = document.createElement("li");
    let detail;
    if (r.setsDetail && r.setsDetail.length >= 1) {
      const easeMark = { hard: " 😖", normal: " 🙂", easy: " 😆" };
      detail = r.setsDetail.map(function (s) {
        return ((ex && ex.type === "time") ? s.reps + "秒" : s.weight + "kg×" + s.reps + "回") +
          (easeMark[s.ease] || "");
      }).join(" / ");
    } else if (ex && ex.type === "time") {
      detail = r.reps + "秒 × " + r.sets + "セット";
    } else {
      detail = r.weight + "kg × " + r.reps + "回 × " + r.sets + "セット";
    }
    li.innerHTML =
      '<button class="history-delete" type="button">削除</button>' +
      '<div class="history-main">' + exName + "（" + partName(r.part) + "）</div>" +
      '<div class="history-sub">' + r.date + " ／ " + detail + " ／ +" + r.rp.toLocaleString() + " RP" +
      (r.isPB ? " ／ 自己ベスト更新！" : "") + "</div>";
    // 削除ボタン：間違えた記録を取り消すため
    li.querySelector(".history-delete").addEventListener("click", function () {
      saveRecords(loadRecords().filter(function (x) { return x.id !== r.id; }));
      renderHistory();
      renderHome();
    });
    list.appendChild(li);
  });
}

/* ================================================================
   8. 画面の切り替え（切り替え時に各画面を最新状態に描き直す）
   ================================================================ */
function showView(viewName) {
  document.querySelectorAll(".tab").forEach(function (tab) {
    tab.classList.toggle("active", tab.dataset.view === viewName);
  });
  document.querySelectorAll(".view").forEach(function (view) {
    view.classList.toggle("active", view.id === "view-" + viewName);
  });
  if (viewName === "home") renderHome();
  if (viewName === "roadmap") renderRoadmap();
  if (viewName === "titles") renderTitles();
  if (viewName === "history") renderHistory();
  if (viewName === "record") renderToday();
}

/* ================================================================
   9. 記録フォームまわり（v1から流用＋ライブRP表示）
   ================================================================ */
/* 部位セレクトや種目セレクトの中身を作る */
function buildSelects() {
  const filter = document.getElementById("input-part-filter");
  filter.innerHTML = '<option value="">すべての部位</option>' +
    PARTS.map(function (p) { return '<option value="' + p.id + '">' + p.name + "</option>"; }).join("");

  const customPart = document.getElementById("custom-part");
  customPart.innerHTML =
    PARTS.map(function (p) { return '<option value="' + p.id + '">' + p.name + "</option>"; }).join("");

  refreshExerciseOptions("");
}

/* 選んだ部位に合わせて種目の候補を絞る */
function refreshExerciseOptions(partId, keepExerciseId) {
  const select = document.getElementById("input-exercise");
  const exercises = getAllExercises().filter(function (ex) {
    return !partId || ex.part === partId;
  });
  select.innerHTML = exercises.map(function (ex) {
    return '<option value="' + ex.id + '">' + ex.name + "（" + partName(ex.part) + "・" + TYPE_LABELS[ex.type] + "）</option>";
  }).join("");
  if (keepExerciseId && exercises.some(function (ex) { return ex.id === keepExerciseId; })) {
    select.value = keepExerciseId;
  }
  updateExerciseNote();
  updateLiveRP();
}

/* 種目に応じて入力欄の説明を変える（時間系は「秒数」など） */
function updateExerciseNote() {
  const ex = exerciseById(document.getElementById("input-exercise").value);
  const note = document.getElementById("exercise-type-note");
  const repsLabel = document.getElementById("label-reps");
  if (!ex) { note.textContent = ""; return; }
  if (ex.type === "time") {
    note.textContent = "時間系の種目です。「回数」の欄に秒数を入れてください（例：プランク60秒 → 60）。";
    repsLabel.firstChild.textContent = "秒数 ";
  } else if (ex.type === "bodyweight") {
    note.textContent = "自重系の種目です。重量は空欄でOK（体重 " + CONFIG.DEFAULT_BODYWEIGHT_KG + "kgとして計算します）。加重している場合は重さを入れてください。";
    repsLabel.firstChild.textContent = "回数 ";
  } else {
    note.textContent = "重量系の種目です。";
    repsLabel.firstChild.textContent = "回数 ";
  }
}


/* セット行：1行目（重量・回数）＋追加行をまとめて読む */
function getSetRows() {
  const rows = [{
    weight: parseFloat(document.getElementById("input-weight").value) || 0,
    reps: parseInt(document.getElementById("input-reps").value, 10) || 0
  }];
  document.querySelectorAll(".extra-set").forEach(function (row) {
    rows.push({
      weight: parseFloat(row.querySelector(".es-weight").value) || 0,
      reps: parseInt(row.querySelector(".es-reps").value, 10) || 0
    });
  });
  return rows.filter(function (r) { return r.reps > 0; });
}
function addSetRow(weight, reps) {
  const box = document.getElementById("extra-sets");
  const n = box.children.length + 2;
  const div = document.createElement("div");
  div.className = "extra-set";
  div.innerHTML =
    "<span>" + n + "セット目</span>" +
    '<input class="es-weight" type="number" inputmode="decimal" min="0" step="0.5" placeholder="kg">' +
    '<input class="es-reps" type="number" inputmode="numeric" min="0" step="1" placeholder="回">' +
    '<button type="button" class="es-remove">✕</button>';
  if (weight) div.querySelector(".es-weight").value = weight;
  if (reps) div.querySelector(".es-reps").value = reps;
  div.querySelector(".es-remove").addEventListener("click", function () {
    div.remove(); updateLiveRP();
  });
  div.querySelectorAll("input").forEach(function (el) {
    el.addEventListener("input", updateLiveRP);
  });
  box.appendChild(div);
}

/* 記録中ライブRP：入力中の内容で得られるRPをその場で計算して見せる。
   計算は保存時と同じ calcRP を使うので、表示と実際の獲得RPは一致します。 */
function updateLiveRP() {
  const el = document.getElementById("live-rp");
  const ex = exerciseById(document.getElementById("input-exercise").value);
  const rows = getSetRows();
  if (!ex || !rows.length || (ex.type === "weight" && rows.some(function (r) { return r.weight <= 0; }))) {
    el.textContent = "入力すると、獲得できるRPがここに出ます。";
    return;
  }
  const records = loadRecords();
  let rp = 0, isPB = false;
  rows.forEach(function (r) {
    const res = calcRP(ex, r.weight, r.reps, 1, records);
    rp += res.rp; if (res.isPB) isPB = true;
  });
  el.textContent = "この内容だと +" + rp.toLocaleString() + " RP" +
    (isPB ? "（自己ベスト更新ボーナス込み！）" : "") +
    " ― " + partName(ex.part) + " に入ります。";
}

/* 「前回の内容をコピー」：同種目の直近の記録を入力欄に戻す */
function copyPrevious() {
  const exerciseId = document.getElementById("input-exercise").value;
  const note = document.getElementById("copy-note");
  const prev = loadRecords()
    .filter(function (r) { return r.exerciseId === exerciseId; })
    .sort(function (a, b) { return b.id - a.id; })[0];
  if (!prev) {
    note.textContent = "この種目の前回記録はまだありません。";
    return;
  }
  const prevRows = prev.setsDetail && prev.setsDetail.length
    ? prev.setsDetail
    : Array.from({ length: prev.sets || 1 }, function () { return { weight: prev.weight, reps: prev.reps }; });
  document.getElementById("input-weight").value = prevRows[0].weight || "";
  document.getElementById("input-reps").value = prevRows[0].reps;
  document.getElementById("extra-sets").innerHTML = "";
  prevRows.slice(1).forEach(function (r) { addSetRow(r.weight, r.reps); });
  note.textContent = "前回（" + prev.date + "）の内容を入れました。";
  updateLiveRP();
}

/* 記録を保存する。保存前にその部位のランクを覚えておき、
   保存後に上がっていたらランクアップ演出を出す */
function saveRecord() {
  const note = document.getElementById("save-note");
  const ex = exerciseById(document.getElementById("input-exercise").value);
  const rows = getSetRows();
  if (!ex) { note.textContent = "種目を選んでください。"; return; }
  if (!rows.length) { note.textContent = "回数（秒数）を入れてください。"; return; }
  if (ex.type === "weight" && rows.some(function (r) { return r.weight <= 0; })) {
    note.textContent = "重量系の種目は各セットの重量を入れてください。"; return;
  }
  const weight = Math.max.apply(null, rows.map(function (r) { return r.weight; }));
  const reps = rows.reduce(function (s, r) { return s + r.reps; }, 0);
  const sets = rows.length;

  const records = loadRecords();
  const before = rankForPart(ex.part, records);
  let result = { rp: 0, volume: 0, isPB: false };
  rows.forEach(function (r) {
    const res = calcRP(ex, r.weight, r.reps, 1, records);
    result.rp += res.rp; result.volume += res.volume;
    if (res.isPB) result.isPB = true;
  });

  const now = new Date();
  const dateInput = document.getElementById("input-date").value;
  let dateStr = now.toLocaleDateString("ja-JP") + " " + now.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
  if (dateInput) {
    const p = dateInput.split("-");
    dateStr = (+p[0]) + "/" + (+p[1]) + "/" + (+p[2]) + " 12:00";
  }
  records.push({
    id: Date.now(),
    date: dateStr,
    exerciseId: ex.id,
    exerciseName: ex.name, // 種目が後で消えても履歴が読めるよう名前も残す
    part: ex.part,
    weight: weight, reps: reps, sets: sets, setsDetail: rows,
    volume: result.volume, rp: result.rp, isPB: result.isPB,
  });
  saveRecords(records);

  const after = rankForPart(ex.part, records);
  note.textContent = "+" + result.rp.toLocaleString() + " RP を獲得しました。" + (result.isPB ? "自己ベスト更新ボーナス込みです！" : "");

  selectedPart = ex.part;
  showView("home");

  // ランクが上がっていたらバナー＋対象部位のハイライトを光らせる
  if (after.index > before.index) {
    const banner = document.getElementById("rankup-banner");
    banner.textContent = "🎉 ランクアップ！ " + partName(ex.part) + " が「" + after.name + "」になりました！";
    banner.classList.remove("hidden");
    const pos = MAP_POSITIONS[ex.part] || {};
    if (!pos[currentSide] && pos[currentSide === "front" ? "back" : "front"]) {
      setSide(currentSide === "front" ? "back" : "front");
    }
    const hl = document.getElementById("highlight");
    hl.classList.add("rankup-glow");
    setTimeout(function () { hl.classList.remove("rankup-glow"); }, 3200);
    setTimeout(function () { banner.classList.add("hidden"); }, 5000);
  }
}

/* カスタム種目の追加 */
function addCustomExercise() {
  const note = document.getElementById("custom-note");
  const name = document.getElementById("custom-name").value.trim();
  const part = document.getElementById("custom-part").value;
  const type = document.getElementById("custom-type").value;
  if (!name) { note.textContent = "種目名を入れてください。"; return; }
  if (getAllExercises().some(function (ex) { return ex.name === name; })) {
    note.textContent = "同じ名前の種目が既にあります。";
    return;
  }
  const list = loadCustomExercises();
  const newEx = { id: "custom-" + Date.now(), name: name, part: part, type: type };
  list.push(newEx);
  saveCustomExercises(list);

  document.getElementById("custom-name").value = "";
  note.textContent = "「" + name + "」を追加しました。上の種目欄から選べます。";
  // 追加した種目をすぐ選べる状態にする
  document.getElementById("input-part-filter").value = "";
  refreshExerciseOptions("", newEx.id);
}

/* ================================================================
   10. イベント登録と初期表示（ページを開いたときの処理）
   ================================================================ */
document.querySelectorAll(".tab").forEach(function (tab) {
  tab.addEventListener("click", function () { showView(tab.dataset.view); });
});
document.getElementById("tab-front").addEventListener("click", function () { setSide("front"); });
document.getElementById("tab-back").addEventListener("click", function () { setSide("back"); });
document.getElementById("btn-rotate").addEventListener("click", function () {
  setSide(currentSide === "front" ? "back" : "front");
});
document.getElementById("d-record").addEventListener("click", function () {
  if (!selectedPart) return;
  // 選んだ部位で絞り込んだ状態で記録画面へ
  document.getElementById("input-part-filter").value = selectedPart;
  refreshExerciseOptions(selectedPart);
  showView("record");
});
document.getElementById("input-part-filter").addEventListener("change", function () {
  refreshExerciseOptions(this.value);
});
document.getElementById("input-exercise").addEventListener("change", function () {
  updateExerciseNote();
  updateLiveRP();
});
["input-weight", "input-reps"].forEach(function (id) {
  document.getElementById(id).addEventListener("input", updateLiveRP);
});
document.getElementById("btn-copy-prev").addEventListener("click", copyPrevious);
document.getElementById("btn-save").addEventListener("click", saveRecord);
document.getElementById("btn-add-exercise").addEventListener("click", addCustomExercise);

/* PWA：Service Worker（単純なキャッシュのみ）を登録する。
   file:// で開いた場合など、使えない環境では何もしません。 */
if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
  navigator.serviceWorker.register("sw.js").catch(function () {});
}

/* 最初の表示 */
buildSelects();
renderHome();

document.getElementById("cal-prev").addEventListener("click", function () {
  calCursor.mo--; if (calCursor.mo < 1) { calCursor.mo = 12; calCursor.y--; }
  renderHistory();
});
document.getElementById("cal-next").addEventListener("click", function () {
  calCursor.mo++; if (calCursor.mo > 12) { calCursor.mo = 1; calCursor.y++; }
  renderHistory();
});

/* ================================================================
   バックアップ（書き出し・読み込み）
   記録とカスタム種目をJSONファイルにして保存／復元します。
   サーバーは使わないので費用はかかりません。
   ================================================================ */
document.getElementById("backup-export").addEventListener("click", async function () {
  const data = {
    app: "muscle-rank",
    exportedAt: new Date().toISOString(),
    records: loadRecords(),
    customExercises: loadCustomExercises()
  };
  const text = JSON.stringify(data, null, 2);
  const name = "muscle-rank-backup-" + new Date().toISOString().slice(0, 10) + ".json";
  const file = new File([text], name, { type: "application/json" });
  const msg = document.getElementById("backup-msg");
  /* iPhoneでは共有シートから「ファイルに保存」が一番確実 */
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "筋肉ランク バックアップ" });
      msg.textContent = "書き出しました。ファイルアプリやiCloudに保存してください。";
      return;
    } catch (e) { if (e.name === "AbortError") return; }
  }
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  msg.textContent = "書き出しました。";
});
document.getElementById("backup-import").addEventListener("change", function (ev) {
  const f = ev.target.files[0];
  const msg = document.getElementById("backup-msg");
  if (!f) return;
  f.text().then(function (text) {
    let data;
    try { data = JSON.parse(text); } catch (e) { msg.textContent = "読み込めませんでした。バックアップファイルを選んでください。"; return; }
    if (!data || !Array.isArray(data.records)) { msg.textContent = "筋肉ランクのバックアップファイルではないようです。"; return; }
    /* 既存の記録は消さず、idが重ならないものだけ足す（安全側） */
    const current = loadRecords();
    const ids = {};
    current.forEach(function (r) { ids[r.id] = true; });
    let added = 0;
    data.records.forEach(function (r) { if (!ids[r.id]) { current.push(r); added++; } });
    saveRecords(current);
    if (Array.isArray(data.customExercises)) {
      const cur = loadCustomExercises();
      const cids = {};
      cur.forEach(function (x) { cids[x.id] = true; });
      data.customExercises.forEach(function (x) { if (!cids[x.id]) cur.push(x); });
      saveCustomExercises(cur);
    }
    msg.textContent = added + "件の記録を読み込みました。";
    renderHistory(); renderHome();
  });
  ev.target.value = "";
});


/* 日付欄の初期値＝今日（未来日は選べない） */
(function () {
  const el = document.getElementById("input-date");
  const n = new Date();
  const iso = n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0") + "-" + String(n.getDate()).padStart(2, "0");
  el.value = iso; el.max = iso;
})();

/* ================================================================
   他アプリのCSV取り込み（筋トレMEMO・Strong・Hevyなど）
   列名から 日付/種目/重量/回数 を探して読みます。
   同じ日・同じ種目・同じ重量×回数の行はセット数にまとめます。
   種目名が一致しないものは、名前から部位を推測してカスタム種目化。
   ================================================================ */
function guessPart(name) {
  const rules = [
    [/ベンチ|フライ|チェスト|腕立て|プッシュアップ/, "chest"],
    [/スクワット|レッグ|ランジ|カーフ|デッドリフト/, "legs"],
    [/ラット|ロー|懸垂|チンニング|プルダウン|背筋/, "back"],
    [/ショルダー|サイドレイズ|リアレイズ|アップライト/, "shoulders"],
    [/カール/, "biceps"],
    [/プレスダウン|エクステンション|ディップス|キックバック/, "triceps"],
    [/クランチ|プランク|レッグレイズ|アブ/, "core"]
  ];
  for (const r of rules) if (r[0].test(name)) return r[1];
  return null;
}
document.getElementById("csv-import").addEventListener("change", function (ev) {
  const f = ev.target.files[0];
  const msg = document.getElementById("backup-msg");
  if (!f) return;
  f.text().then(function (text) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length < 2) { msg.textContent = "CSVの中身が読めませんでした。"; return; }
    const split = function (l) { return l.split(",").map(function (s) { return s.trim().replace(/^"|"$/g, ""); }); };
    const head = split(lines[0]);
    const find = function (keys) {
      for (let i = 0; i < head.length; i++)
        for (const k of keys) if (head[i].toLowerCase().includes(k)) return i;
      return -1;
    };
    const ci = {
      date: find(["日付", "date"]),
      name: find(["種目", "exercise", "メニュー"]),
      weight: find(["重量", "weight", "kg"]),
      reps: find(["回数", "reps", "rep"])
    };
    if (ci.date < 0 || ci.name < 0 || ci.reps < 0) {
      msg.textContent = "列（日付・種目・回数）が見つかりませんでした。形式をモコに教えてください。";
      return;
    }
    /* 行を集計：日付+種目+重量+回数 → セット数 */
    const agg = {};
    lines.slice(1).forEach(function (l) {
      const c = split(l);
      const dm = String(c[ci.date]).match(/(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
      if (!dm || !c[ci.name]) return;
      const weight = ci.weight >= 0 ? parseFloat(c[ci.weight]) || 0 : 0;
      const reps = parseInt(c[ci.reps], 10) || 0;
      if (reps <= 0) return;
      const key = dm[1] + "/" + (+dm[2]) + "/" + (+dm[3]) + "|" + c[ci.name] + "|" + weight + "|" + reps;
      agg[key] = (agg[key] || 0) + 1;
    });
    const records = loadRecords();
    const customs = loadCustomExercises();
    let added = 0, skipped = 0;
    Object.keys(agg).sort().forEach(function (key) {
      const p = key.split("|");
      const dateStr = p[0] + " 12:00", name = p[1], weight = parseFloat(p[2]), reps = parseInt(p[3], 10), sets = agg[key];
      let ex = getAllExercises().find(function (e) { return e.name === name; });
      if (!ex) {
        const part = guessPart(name);
        if (!part) { skipped++; return; }
        ex = { id: "custom-" + Date.now() + "-" + added, name: name, part: part, type: weight > 0 ? "weight" : "bodyweight" };
        customs.push(ex); saveCustomExercises(customs);
      }
      const result = calcRP(ex, weight, reps, sets, records);
      records.push({
        id: Date.now() + added, date: dateStr, exerciseId: ex.id, exerciseName: ex.name,
        part: ex.part, weight: weight, reps: reps, sets: sets,
        rp: result.rp, isPB: result.isPB
      });
      added++;
    });
    saveRecords(records);
    msg.textContent = added + "件取り込みました" + (skipped ? "（部位が分からず" + skipped + "件スキップ）" : "") + "。";
    renderHistory(); renderHome(); buildSelects();
  });
  ev.target.value = "";
});


/* ================================================================
   シェアカード：全身図＋7部位のランクを1枚の画像にして共有する
   ================================================================ */
document.getElementById("btn-share").addEventListener("click", async function () {
  const records = loadRecords();
  const W = 1080, H = 1350;
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  /* 背景 */
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#14161c"); bg.addColorStop(1, "#1d1a12");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#ffd23f"; ctx.lineWidth = 6;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  /* タイトル */
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffd23f";
  ctx.font = "bold 84px sans-serif";
  ctx.fillText("筋肉ランク", W / 2, 140);
  ctx.fillStyle = "#ffffff";
  ctx.font = "36px sans-serif";
  const totalRP = records.reduce(function (s, r) { return s + r.rp; }, 0);
  ctx.fillText("累計 " + totalRP.toLocaleString() + " RP", W / 2, 200);
  /* 全身図：塗り替え済み身体を前面・背面並べて使う */
  const bodyCv = document.getElementById("body-canvas");
  const snap = function () {
    const c = document.createElement("canvas");
    c.width = bodyCv.width; c.height = bodyCv.height;
    c.getContext("2d").drawImage(bodyCv, 0, 0);
    return c;
  };
  const keepSide = currentSide;
  currentSide = "front"; await drawBody();
  const frontSnap = snap();
  currentSide = "back"; await drawBody();
  const backSnap = snap();
  currentSide = keepSide; await drawBody();
  const ih = 620, iw = ih * frontSnap.width / frontSnap.height;
  ctx.drawImage(frontSnap, W / 2 - iw - 10, 230, iw, ih);
  ctx.drawImage(backSnap, W / 2 + 10, 230, iw, ih);
  /* 7部位のランク（2列） */
  ctx.font = "bold 44px sans-serif";
  PARTS.forEach(function (part, i) {
    const info = rankForPart(part.id, records);
    const col = i % 2, row = Math.floor(i / 2);
    const x = col === 0 ? 120 : W / 2 + 60;
    const y = 950 + row * 78;
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(part.name, x, y);
    ctx.fillStyle = TIER_COLORS[info.tier];
    ctx.fillText(info.name, x + 110, y);
  });
  /* フッター */
  ctx.textAlign = "center";
  ctx.fillStyle = "#cccccc";
  ctx.font = "32px sans-serif";
  ctx.fillText("rankup-studio.github.io/muscle-rank", W / 2, H - 60);
  /* 共有 or ダウンロード */
  cv.toBlob(async function (blob) {
    const file = new File([blob], "muscle-rank-card.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: "筋肉ランク", text: "私の筋肉ランク！ #筋肉ランク" });
        return;
      } catch (e) { if (e.name === "AbortError") return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "muscle-rank-card.png"; a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }, "image/png");
});


/* ホーム上部の大きな記録ボタン */
document.getElementById("btn-record-top").addEventListener("click", function () {
  showView("record");
});


document.getElementById("btn-add-set").addEventListener("click", function () {
  const rows = getSetRows();
  const last = rows[rows.length - 1] || { weight: "", reps: "" };
  addSetRow(last.weight, last.reps);
  updateLiveRP();
});


/* ================================================================
   今日のトレーニング（カード式記録）
   ＋ボタン → 部位グループの種目選択 → カードにセットを足していく
   ================================================================ */
const draftExercises = [];
function selectedDateKey() {
  const v = document.getElementById("input-date").value;
  if (!v) { const n = new Date(); return n.getFullYear() + "/" + (n.getMonth() + 1) + "/" + n.getDate(); }
  const p = v.split("-");
  return (+p[0]) + "/" + (+p[1]) + "/" + (+p[2]);
}
function recalcRecord(r, allRecords) {
  const ex = exerciseById(r.exerciseId) || { id: r.exerciseId, name: r.exerciseName, part: r.part, type: "weight" };
  const rows = r.setsDetail && r.setsDetail.length ? r.setsDetail : [{ weight: r.weight, reps: r.reps }];
  let rp = 0, vol = 0;
  rows.forEach(function (s, i) {
    const w = s.weight > 0 ? s.weight : (ex.type === "bodyweight" ? CONFIG.DEFAULT_BODYWEIGHT_KG : 0);
    const v = ex.type === "time" ? s.reps : w * s.reps;
    vol += v;
    const eff = i >= CONFIG.FULL_SETS ? CONFIG.OVER_SET_EFFICIENCY : 1;
    rp += (ex.type === "time" ? v * (CONFIG.TIME_RP_PER_60SEC / 60) : v * eff);
  });
  const prevVolumes = allRecords
    .filter(function (x) { return x.id !== r.id && x.exerciseId === r.exerciseId; })
    .map(function (x) { return x.volume || 0; });
  const isPB = prevVolumes.length > 0 && vol > Math.max.apply(null, prevVolumes);
  if (isPB) rp = rp * CONFIG.PB_BONUS;
  r.rp = Math.round(rp); r.volume = vol; r.isPB = isPB;
  r.sets = rows.length;
  r.weight = Math.max.apply(null, rows.map(function (s) { return s.weight; }));
  r.reps = rows.reduce(function (s, x) { return s + x.reps; }, 0);
}
/* 同じ重量で、回数を落とさずに😆が3セット続いたら、次に挑戦する目安の
   重量を返す（無ければ null）。
   重量がばらばらの3回（ウォームアップの刻み等）では提案しない。
   回数が落ちている3回（例：60kg×10回→8回→5回で全部😆）でも提案しない。
   日によって体調が違うので、「同じ重量・回数を落とさない・余裕」が
   3回そろって初めて、重量を上げる目安にする。 */
function easeSuggestWeight(records, exerciseId) {
  const sets = [];
  records.filter(function (x) { return x.exerciseId === exerciseId; })
    .sort(function (x, y) { return x.id - y.id; })
    .forEach(function (x) {
      (x.setsDetail || []).forEach(function (s) { sets.push(s); });
    });
  const last3 = sets.slice(-3);
  if (last3.length === 3 &&
      last3.every(function (s) { return s.ease === "easy" && s.weight === last3[2].weight; }) &&
      last3[0].reps <= last3[1].reps && last3[1].reps <= last3[2].reps &&
      last3[2].weight > 0) {
    return last3[2].weight + 2.5;
  }
  return null;
}

/* ================================================================
   休憩タイマー
   セットを記録したら自動で開始（既定90秒）。60/90/120秒に切り替え可。
   終了時刻から逆算するので、画面を切り替えたり少し離れたりしてもずれない。
   終わったら音（WebAudio）とバイブ（対応端末のみ）で知らせる。
   ※iPhoneではマナーモードだと音が出ないことがあるため、画面表示も残す。
   ================================================================ */
let restTimerId = null;
let restEndAt = 0;
let restSeconds = 90;
let restAudioCtx = null;
function restBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!restAudioCtx) restAudioCtx = new Ctx();
    if (restAudioCtx.state === "suspended") restAudioCtx.resume();
    [0, 0.25, 0.5].forEach(function (delay) {
      const osc = restAudioCtx.createOscillator();
      const gain = restAudioCtx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.15, restAudioCtx.currentTime + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, restAudioCtx.currentTime + delay + 0.2);
      osc.connect(gain); gain.connect(restAudioCtx.destination);
      osc.start(restAudioCtx.currentTime + delay);
      osc.stop(restAudioCtx.currentTime + delay + 0.22);
    });
  } catch (e) { /* 音が出なくても画面表示で知らせる */ }
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function restRender() {
  const bar = document.getElementById("rest-timer");
  const count = document.getElementById("rest-count");
  const remain = Math.max(0, Math.ceil((restEndAt - Date.now()) / 1000));
  count.textContent = Math.floor(remain / 60) + ":" + String(remain % 60).padStart(2, "0");
  if (remain <= 0) {
    clearInterval(restTimerId); restTimerId = null;
    bar.classList.add("done");
    count.textContent = "おわり！";
    restBeep(); restNotify();
    setTimeout(function () { bar.classList.add("hidden"); bar.classList.remove("done"); }, 15000);
  }
}
function startRestTimer(seconds) {
  if (seconds) restSeconds = seconds;
  const bar = document.getElementById("rest-timer");
  bar.classList.remove("hidden", "done");
  bar.querySelectorAll("[data-rest]").forEach(function (b) {
    b.classList.toggle("on", +b.dataset.rest === restSeconds);
  });
  restEndAt = Date.now() + restSeconds * 1000;
  clearInterval(restTimerId);
  restRender();
  restTimerId = setInterval(restRender, 250);
  /* セット記録のタップ直後なので、ここで音の準備をしておく（iOS対策） */
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      if (!restAudioCtx) restAudioCtx = new Ctx();
      if (restAudioCtx.state === "suspended") restAudioCtx.resume();
    }
  } catch (e) { /* 無視 */ }
}
function stopRestTimer() {
  clearInterval(restTimerId); restTimerId = null;
  document.getElementById("rest-timer").classList.add("hidden");
}
document.querySelectorAll("#rest-timer [data-rest]").forEach(function (b) {
  b.addEventListener("click", function () { startRestTimer(+b.dataset.rest); });
});
document.getElementById("rest-stop").addEventListener("click", stopRestTimer);
/* 今日の記録の時だけタイマーを始める（過去日の入力では始めない） */
/* タイマーは手動開始。開始ボタンで通知許可も求める */
document.getElementById("rest-start").addEventListener("click", function () {
  const sec = parseInt(document.getElementById("rest-seconds").value, 10);
  if (sec > 0) restSeconds = sec;
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission();
  }
  startRestTimer();
});
function restNotify() {
  if ("Notification" in window && Notification.permission === "granted") {
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) {
        reg.showNotification("筋肉ランク", { body: "休憩おわり！次のセットへ" });
      }).catch(function () {});
    } else {
      new Notification("筋肉ランク", { body: "休憩おわり！次のセットへ" });
    }
  }
}

function renderToday() {
  const key = selectedDateKey();
  const records = loadRecords();
  const todays = records.filter(function (r) {
    const d = recordDay(r); return d && d.key === key;
  }).sort(function (x, y) { return x.id - y.id; });
  const list = document.getElementById("today-list");
  list.innerHTML = "";
  document.getElementById("today-empty").style.display = todays.length ? "none" : "block";
  const totalRP = todays.reduce(function (s, r) { return s + r.rp; }, 0);
  document.getElementById("today-summary").textContent =
    todays.length ? todays.length + "種目 ／ 合計 +" + totalRP.toLocaleString() + " RP" : "";
  todays.forEach(function (r) {
    const ex = exerciseById(r.exerciseId);
    const rows = r.setsDetail && r.setsDetail.length ? r.setsDetail : [{ weight: r.weight, reps: r.reps }];
    const card = document.createElement("div");
    card.className = "today-card";
    let html = '<div class="today-head"><span>' + r.exerciseName + '</span><span class="today-rp">+' + r.rp.toLocaleString() + ' RP</span></div>';
    rows.forEach(function (s, i) {
      html += '<div class="today-set"><span>' + (i + 1) + '</span><b>' +
        ((ex && ex.type === "time") ? s.reps + "秒" : s.weight + "kg × " + s.reps + "回") +
        '</b><span class="ease-btns">' +
        ["hard|😖", "normal|🙂", "easy|😆"].map(function (p) {
          const v = p.split("|");
          return '<button type="button" class="ease-btn' + (s.ease === v[0] ? " on" : "") +
            '" data-i="' + i + '" data-ease="' + v[0] + '">' + v[1] + '</button>';
        }).join("") +
        '</span><button type="button" class="set-del" data-i="' + i + '">✕</button></div>';
    });
    const last = rows[rows.length - 1];
    const suggestW = easeSuggestWeight(records, r.exerciseId);
    if (suggestW) {
      html += '<p class="ease-suggest">😆 同じ重量で回数を落とさず余裕が3回続いてます。次は ' +
        suggestW + 'kg に挑戦してみる目安です（無理のない範囲で）</p>';
    }
    html += '<div class="today-add">' +
      '<input class="ta-weight" type="number" inputmode="decimal" step="0.5" placeholder="kg" value="' + (last.weight || "") + '">' +
      '<input class="ta-reps" type="number" inputmode="numeric" placeholder="回" value="' + (last.reps || "") + '">' +
      '<button type="button" class="ta-btn">＋セット</button></div>';
    card.innerHTML = html;
    card.querySelector(".ta-btn").addEventListener("click", function () {
      const w = parseFloat(card.querySelector(".ta-weight").value) || 0;
      const reps = parseInt(card.querySelector(".ta-reps").value, 10) || 0;
      if (reps <= 0) return;
      const all = loadRecords();
      const rec = all.find(function (x) { return x.id === r.id; });
      if (!rec.setsDetail) rec.setsDetail = rows.slice();
      rec.setsDetail.push({ weight: w, reps: reps });
      recalcRecord(rec, all);
      saveRecords(all);
      renderToday(); renderHome();
      
    });
    card.querySelectorAll(".set-del").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const all = loadRecords();
        const rec = all.find(function (x) { return x.id === r.id; });
        if (!rec.setsDetail) rec.setsDetail = rows.slice();
        rec.setsDetail.splice(+btn.dataset.i, 1);
        if (!rec.setsDetail.length) {
          saveRecords(all.filter(function (x) { return x.id !== r.id; }));
        } else {
          recalcRecord(rec, all);
          saveRecords(all);
        }
        renderToday(); renderHome();
      });
    });
    card.querySelectorAll(".ease-btn").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const all = loadRecords();
        const rec = all.find(function (x) { return x.id === r.id; });
        if (!rec.setsDetail) rec.setsDetail = rows.slice();
        const cur = rec.setsDetail[+btn.dataset.i].ease;
        rec.setsDetail[+btn.dataset.i].ease = cur === btn.dataset.ease ? null : btn.dataset.ease;
        saveRecords(all);
        renderToday();
      });
    });
    list.appendChild(card);
  });
  draftExercises.forEach(function (exId) {
    if (todays.some(function (r) { return r.exerciseId === exId; })) return;
    const ex = exerciseById(exId);
    if (!ex) return;
    const prev = records.filter(function (r) { return r.exerciseId === exId; })
      .sort(function (x, y) { return y.id - x.id; })[0];
    const prevLast = prev && prev.setsDetail && prev.setsDetail.length
      ? prev.setsDetail[prev.setsDetail.length - 1]
      : { weight: prev ? prev.weight : "", reps: prev ? prev.reps : "" };
    const card = document.createElement("div");
    card.className = "today-card draft";
    const draftSuggestW = easeSuggestWeight(records, exId);
    card.innerHTML = '<div class="today-head"><span>' + ex.name + '</span><span class="muted">未記録</span></div>' +
      (draftSuggestW
        ? '<p class="ease-suggest">😆 同じ重量で回数を落とさず余裕が3回続いてます。次は ' +
          draftSuggestW + 'kg に挑戦してみる目安です（無理のない範囲で）</p>'
        : "") +
      '<div class="today-add">' +
      '<input class="ta-weight" type="number" inputmode="decimal" step="0.5" placeholder="kg" value="' + (prevLast.weight || "") + '">' +
      '<input class="ta-reps" type="number" inputmode="numeric" placeholder="回" value="' + (prevLast.reps || "") + '">' +
      '<button type="button" class="ta-btn">＋セット</button></div>';
    card.querySelector(".ta-btn").addEventListener("click", function () {
      const w = parseFloat(card.querySelector(".ta-weight").value) || 0;
      const reps = parseInt(card.querySelector(".ta-reps").value, 10) || 0;
      if (reps <= 0) return;
      const all = loadRecords();
      const rec = {
        id: Date.now(), date: key + " 12:00", exerciseId: ex.id, exerciseName: ex.name,
        part: ex.part, weight: 0, reps: 0, sets: 1, setsDetail: [{ weight: w, reps: reps }],
        volume: 0, rp: 0, isPB: false
      };
      all.push(rec);
      recalcRecord(rec, all);
      saveRecords(all);
      const di = draftExercises.indexOf(exId);
      if (di >= 0) draftExercises.splice(di, 1);
      renderToday(); renderHome();
      
    });
    list.appendChild(card);
  });
  document.getElementById("today-empty").style.display =
    (todays.length || draftExercises.length) ? "none" : "block";
}
function openPicker() {
  const records = loadRecords();
  const recentIds = [];
  records.slice().sort(function (x, y) { return y.id - x.id; }).forEach(function (r) {
    if (!recentIds.includes(r.exerciseId) && recentIds.length < 5) recentIds.push(r.exerciseId);
  });
  const box = document.getElementById("picker-list");
  box.innerHTML = "";
  const addGroup = function (title, exercises) {
    if (!exercises.length) return;
    const head = document.createElement("div");
    head.className = "picker-group";
    head.textContent = title;
    box.appendChild(head);
    exercises.forEach(function (ex) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "picker-item";
      b.textContent = ex.name;
      b.addEventListener("click", function () { pickExercise(ex); });
      box.appendChild(b);
    });
  };
  addGroup("最近やった種目", recentIds.map(exerciseById).filter(Boolean));
  PARTS.forEach(function (part) {
    addGroup(part.name, getAllExercises().filter(function (e) { return e.part === part.id; }));
  });
  document.getElementById("picker").classList.remove("hidden");
  document.body.style.overflow = "hidden";
}
function pickExercise(ex) {
  document.getElementById("picker").classList.add("hidden");
  document.body.style.overflow = "";
  if (!draftExercises.includes(ex.id)) draftExercises.push(ex.id);
  renderToday();
}
document.getElementById("fab-add").addEventListener("click", openPicker);
document.getElementById("picker-close").addEventListener("click", function () {
  document.getElementById("picker").classList.add("hidden");
  document.body.style.overflow = "";
});
document.getElementById("btn-finish").addEventListener("click", function () {
  draftExercises.length = 0;
  renderHome();
  showView("home");
});
document.getElementById("input-date").addEventListener("change", renderToday);

renderToday();
renderHistory();
