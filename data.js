/* ============================================================
   data.js ― 設定と初期データをまとめたファイル
   ------------------------------------------------------------
   このファイルの役割:
     アプリの「数字」と「初期データ」を全部ここに集めています。
     バランスを変えたいときは、まずこのファイルだけを見てください。
     画面の動きや計算の仕組みは app.js にあります。

   よく変える場所:
     ・CONFIG.ACCEL_MODE … ランクが上がる速さ（加速モード ON/OFF）
     ・RANKS            … ランクの名前と、必要RP（閾値）
     ・TIER_COLORS      … ランクごとの全身図の色
     ・CONFIG.PB_BONUS  … 自己ベスト更新時のRPボーナス倍率
     ・INITIAL_EXERCISES… 最初から入っている種目の一覧
   ============================================================ */

"use strict";

/* ---------- 全体設定 ---------- */
const CONFIG = {
  /* 加速モード（プロトタイプ用の仮置き）:
     true  = ランク閾値を正式案の 1/10 にして、短時間の試用でも
             ランクアップの感触を確かめられるようにする。
     false = 正式案の閾値そのまま。
     正式リリース時は false にし、閾値の最終調整は RANKS 側で行う想定。 */
  ACCEL_MODE: true,
  ACCEL_DIVISOR: 10, // 加速モード時に閾値を割る数（10 = 1/10）

  /* 自己ベスト（その種目の過去最大ボリューム）更新時のボーナス。
     その記録で得るRPがこの倍率になります。仮置き: 1.25倍 */
  PB_BONUS: 1.25,

  /* 効率低下（チート対策の簡略版）:
     同一種目で FULL_SETS セットを超えた分は、RP効率が
     OVER_SET_EFFICIENCY 倍になります。仮置き: 6セット目以降 ×0.5
     ※プロトタイプではセット数を一括入力する形のため、
       「最初の5セットは通常、6セット目以降の分だけ半減」と簡略化しています。 */
  FULL_SETS: 5,
  OVER_SET_EFFICIENCY: 0.5,

  /* 自重系の種目で重量を空欄にした場合に使う体重（kg）。
     正式版ではプロフィールの体重設定から取る想定の仮置きです。 */
  DEFAULT_BODYWEIGHT_KG: 65,

  /* 時間系の種目（プランクなど）の換算: 60秒 = 100RP を基準に、
     1秒あたりのRPを決めています。仮置きです。 */
  TIME_RP_PER_60SEC: 100,

  /* 保存先のキー（localStorage の中の名前）。
     変えると今までの記録が見えなくなるので、通常は変えないでください。 */
  STORAGE_RECORDS_KEY: "muscleRank.records.v1",
  STORAGE_CUSTOM_KEY: "muscleRank.customExercises.v1",
};

/* ---------- 部位（7部位） ----------
   id はコード内で使う英語の鍵、name は画面に出る日本語名です。
   部位を増やしたい場合はここに足し、全身図（index.html の SVG）に
   同じ id の図形を追加する必要があります。 */
const PARTS = [
  { id: "chest",    name: "胸" },
  { id: "back",     name: "背中" },
  { id: "shoulder", name: "肩" },
  { id: "biceps",   name: "二頭" },   // 上腕二頭筋
  { id: "triceps",  name: "三頭" },   // 上腕三頭筋
  { id: "legs",     name: "脚" },
  { id: "core",     name: "体幹" },
];

/* ---------- ランク帯ごとの色（全身図の塗り分け） ----------
   色を変えたいときはここのカラーコードだけ変えればOKです。
   none は「まだ記録がない部位」の色です。 */
const TIER_COLORS = {
  none:     "#6b7280", // グレー（未記録）
  bronze:   "#b87333", // 銅色
  silver:   "#c9ced6", // 銀色
  gold:     "#ffd23f", // 金色
  platinum: "#a5e8e0", // 淡い水色
  diamond:  "#38bdf8", // 青系（水色〜青）
  master:   "#a855f7", // 紫（特別色）
};

/* ---------- ランク一覧（下から上） ----------
   min は「そのランクに到達するために必要な、その部位の累計RP」です。
   これは正式案の値で、加速モード時は自動で 1/10 になります（CONFIG参照）。
   tier は TIER_COLORS の鍵で、色の決め手です。 */
const RANKS = [
  { name: "ブロンズIII", tier: "bronze",   min: 0 },
  { name: "ブロンズII",  tier: "bronze",   min: 3000 },
  { name: "ブロンズI",   tier: "bronze",   min: 7000 },
  { name: "シルバーIII", tier: "silver",   min: 12000 },
  { name: "シルバーII",  tier: "silver",   min: 18000 },
  { name: "シルバーI",   tier: "silver",   min: 25000 },
  { name: "ゴールドIII", tier: "gold",     min: 33000 },
  { name: "ゴールドII",  tier: "gold",     min: 42000 },
  { name: "ゴールドI",   tier: "gold",     min: 52000 },
  { name: "プラチナIII", tier: "platinum", min: 63000 },
  { name: "プラチナII",  tier: "platinum", min: 75000 },
  { name: "プラチナI",   tier: "platinum", min: 88000 },
  { name: "ダイヤIII",   tier: "diamond",  min: 102000 },
  { name: "ダイヤII",    tier: "diamond",  min: 117000 },
  { name: "ダイヤI",     tier: "diamond",  min: 133000 },
  { name: "マスターIII", tier: "master",   min: 150000 },
  { name: "マスターII",  tier: "master",   min: 168000 },
  { name: "マスターI",   tier: "master",   min: 187000 },
];

/* ---------- 初期種目 ----------
   種目を最初から増やしたい場合は、ここに1行足すだけです。
   part は PARTS の id、type は次の3つから:
     "weight"    = 重量系（重さ×回数×セットで計算）
     "bodyweight"= 自重系（重量欄が空なら体重で計算）
     "time"      = 時間系（回数欄に入れた「秒数」で計算）
   アプリの中で追加した「カスタム種目」もこの形で保存され、同じ計算になります。 */
const INITIAL_EXERCISES = [
  // 胸
  { id: "bench", name: "ベンチプレス", part: "chest", type: "weight" },
  { id: "incline-bench", name: "インクラインベンチプレス", part: "chest", type: "weight" },
  { id: "decline-bench", name: "デクラインベンチプレス", part: "chest", type: "weight" },
  { id: "dumbbell-press", name: "ダンベルプレス", part: "chest", type: "weight" },
  { id: "incline-dumbbell-press", name: "インクラインダンベルプレス", part: "chest", type: "weight" },
  { id: "dumbbell-fly", name: "ダンベルフライ", part: "chest", type: "weight" },
  { id: "incline-dumbbell-fly", name: "インクラインダンベルフライ", part: "chest", type: "weight" },
  { id: "cable-fly", name: "ケーブルフライ", part: "chest", type: "weight" },
  { id: "pec-fly", name: "ペックフライ（マシン）", part: "chest", type: "weight" },
  { id: "chest-press-machine", name: "チェストプレス（マシン）", part: "chest", type: "weight" },
  { id: "smith-bench", name: "スミスマシンベンチプレス", part: "chest", type: "weight" },
  { id: "push-up", name: "腕立て伏せ", part: "chest", type: "bodyweight" },
  { id: "dips-chest", name: "ディップス（胸）", part: "chest", type: "bodyweight" },
  // 背中
  { id: "deadlift", name: "デッドリフト", part: "back", type: "weight" },
  { id: "high-row", name: "ハイロウ", part: "back", type: "weight" },
  { id: "low-row", name: "ローロウ", part: "back", type: "weight" },
  { id: "lat-pulldown", name: "ラットプルダウン", part: "back", type: "weight" },
  { id: "bent-row", name: "ベントオーバーロー", part: "back", type: "weight" },
  { id: "dumbbell-row", name: "ダンベルロー", part: "back", type: "weight" },
  { id: "one-arm-row", name: "ワンハンドロー", part: "back", type: "weight" },
  { id: "seated-row", name: "シーテッドロー（ケーブル）", part: "back", type: "weight" },
  { id: "t-bar-row", name: "Tバーロー", part: "back", type: "weight" },
  { id: "machine-row", name: "マシンロー", part: "back", type: "weight" },
  { id: "straight-arm-pulldown", name: "ストレートアームプルダウン", part: "back", type: "weight" },
  { id: "shrug", name: "シュラッグ", part: "back", type: "weight" },
  { id: "back-extension", name: "バックエクステンション", part: "back", type: "weight" },
  { id: "pull-up", name: "懸垂", part: "back", type: "bodyweight" },
  { id: "chin-up", name: "チンアップ（逆手懸垂）", part: "back", type: "bodyweight" },
  // 肩
  { id: "military-press", name: "ミリタリープレス", part: "shoulder", type: "weight" },
  { id: "shoulder-press", name: "ショルダープレス（バーベル）", part: "shoulder", type: "weight" },
  { id: "dumbbell-shoulder-press", name: "ダンベルショルダープレス", part: "shoulder", type: "weight" },
  { id: "arnold-press", name: "アーノルドプレス", part: "shoulder", type: "weight" },
  { id: "machine-shoulder-press", name: "ショルダープレス（マシン）", part: "shoulder", type: "weight" },
  { id: "smith-shoulder-press", name: "スミスマシンショルダープレス", part: "shoulder", type: "weight" },
  { id: "side-raise", name: "サイドレイズ", part: "shoulder", type: "weight" },
  { id: "cable-side-raise", name: "ケーブルサイドレイズ", part: "shoulder", type: "weight" },
  { id: "front-raise", name: "フロントレイズ", part: "shoulder", type: "weight" },
  { id: "rear-raise", name: "リアレイズ", part: "shoulder", type: "weight" },
  { id: "cable-rear-raise", name: "ケーブルリアレイズ", part: "shoulder", type: "weight" },
  { id: "upright-row", name: "アップライトロー", part: "shoulder", type: "weight" },
  { id: "face-pull", name: "フェイスプル", part: "shoulder", type: "weight" },
  // 二頭
  { id: "biceps-curl", name: "バイセップカール", part: "biceps", type: "weight" },
  { id: "barbell-curl", name: "バーベルカール", part: "biceps", type: "weight" },
  { id: "ez-curl", name: "EZバーカール", part: "biceps", type: "weight" },
  { id: "dumbbell-curl", name: "ダンベルカール", part: "biceps", type: "weight" },
  { id: "hammer-curl", name: "ハンマーカール", part: "biceps", type: "weight" },
  { id: "incline-curl", name: "インクラインカール", part: "biceps", type: "weight" },
  { id: "preacher-curl", name: "プリーチャーカール", part: "biceps", type: "weight" },
  { id: "cable-curl", name: "ケーブルカール", part: "biceps", type: "weight" },
  { id: "concentration-curl", name: "コンセントレーションカール", part: "biceps", type: "weight" },
  // 三頭
  { id: "press-down", name: "プレスダウン（ケーブル）", part: "triceps", type: "weight" },
  { id: "rope-press-down", name: "ローププレスダウン", part: "triceps", type: "weight" },
  { id: "overhead-ext", name: "オーバーヘッドエクステンション", part: "triceps", type: "weight" },
  { id: "skull-crusher", name: "スカルクラッシャー", part: "triceps", type: "weight" },
  { id: "kickback", name: "キックバック", part: "triceps", type: "weight" },
  { id: "close-grip-bench", name: "ナローベンチプレス", part: "triceps", type: "weight" },
  { id: "french-press", name: "フレンチプレス", part: "triceps", type: "weight" },
  { id: "dips-triceps", name: "ディップス（三頭）", part: "triceps", type: "bodyweight" },
  { id: "narrow-push-up", name: "ナロー腕立て伏せ", part: "triceps", type: "bodyweight" },
  // 脚
  { id: "squat", name: "スクワット", part: "legs", type: "weight" },
  { id: "front-squat", name: "フロントスクワット", part: "legs", type: "weight" },
  { id: "smith-squat", name: "スミスマシンスクワット", part: "legs", type: "weight" },
  { id: "leg-press", name: "レッグプレス", part: "legs", type: "weight" },
  { id: "hack-squat", name: "ハックスクワット", part: "legs", type: "weight" },
  { id: "leg-extension", name: "レッグエクステンション", part: "legs", type: "weight" },
  { id: "leg-curl", name: "レッグカール", part: "legs", type: "weight" },
  { id: "romanian-deadlift", name: "ルーマニアンデッドリフト", part: "legs", type: "weight" },
  { id: "bulgarian-squat", name: "ブルガリアンスクワット", part: "legs", type: "weight" },
  { id: "lunge", name: "ランジ", part: "legs", type: "weight" },
  { id: "hip-thrust", name: "ヒップスラスト", part: "legs", type: "weight" },
  { id: "calf-raise", name: "カーフレイズ", part: "legs", type: "weight" },
  { id: "seated-calf-raise", name: "シーテッドカーフレイズ", part: "legs", type: "weight" },
  { id: "adductor", name: "アダクター（内転筋）", part: "legs", type: "weight" },
  { id: "abductor", name: "アブダクター（外転筋）", part: "legs", type: "weight" },
  { id: "bodyweight-squat", name: "自重スクワット", part: "legs", type: "bodyweight" },
  // 体幹
  { id: "crunch", name: "クランチ", part: "core", type: "bodyweight" },
  { id: "cable-crunch", name: "ケーブルクランチ", part: "core", type: "bodyweight" },
  { id: "leg-raise", name: "レッグレイズ", part: "core", type: "bodyweight" },
  { id: "hanging-leg-raise", name: "ハンギングレッグレイズ", part: "core", type: "bodyweight" },
  { id: "ab-roller", name: "アブローラー", part: "core", type: "bodyweight" },
  { id: "russian-twist", name: "ロシアンツイスト", part: "core", type: "bodyweight" },
  { id: "sit-up", name: "シットアップ", part: "core", type: "bodyweight" },
  { id: "plank", name: "プランク", part: "core", type: "time" },
  { id: "side-plank", name: "サイドプランク", part: "core", type: "time" },
];


/* ================================================================
   ここから下は Web公開版（webapp）で追加した設定です。
   v1 の設定（CONFIG / PARTS / RANKS / INITIAL_EXERCISES）は
   一切変えていません。数値の流用元は v1 のままです。
   ================================================================ */

/* ---------- 全身マップの部位の位置（v2試作から流用） ----------
   ホームの体の画像（body-front.webp / body-back.webp）の上で、
   部位をタップできる透明な領域と、選択ハイライト（光る輪）を出す位置。
   数字は [左%, 上%, 幅%, 高さ%] で、画像に対する割合です。
   部位によっては片面にしか位置がありません（例：胸は前面のみ、背中は背面のみ）。 */
const MAP_POSITIONS = {
  chest:    { front: [36, 20, 28, 16] },
  shoulder: { front: [14, 21, 20, 13], back: [14, 21, 20, 13] },
  biceps:   { front: [8, 33, 16, 19] },
  triceps:  { back: [8, 33, 16, 19] },
  back:     { back: [32, 17, 36, 32] },
  legs:     { front: [24, 57, 52, 36], back: [24, 59, 52, 34] },
  core:     { front: [38, 37, 24, 19], back: [38, 49, 24, 9] },
};

/* 面ごとにタップできる部位の一覧（MAP_POSITIONS に位置がある部位だけ） */
const MAP_SIDE_PARTS = {
  front: ["shoulder", "chest", "biceps", "core", "legs"],
  back: ["shoulder", "back", "triceps", "core", "legs"],
};

/* ---------- 道標（ベンチプレスの目標ロードマップ） ----------
   対象種目と目標の階段。推定1RMの計算式（Epley式）は app.js 側にあります。
   目標を変えたい場合は targets の数字を変えるだけです。 */
const ROADMAP = {
  exerciseId: "bench",        // 対象種目（INITIAL_EXERCISES の id）
  targets: [80, 90, 100],     // 目標（kg）の階段
  finalTitle: "100kgクラブ",  // 最終目標に付く称号名（称号一覧と対応）
};

/* ---------- 称号（有限の実績リスト） ----------
   「記録データから判定できるもの」だけを定義しています。
   判定の条件は app.js の titleUnlocked() に id ごとに対応させてあります。
   称号を増やすときは、ここに1行足して app.js にも判定を足してください。
   ※ドロップやガチャのようなランダム要素・課金要素は入れない方針です。 */
const TITLES = [
  { id: "first-record", name: "はじめの一歩",   desc: "初めてトレーニングを記録した" },
  { id: "records-10",   name: "継続の力",       desc: "記録が累計10件に到達した" },
  { id: "all-parts",    name: "全身デビュー",   desc: "7部位すべてに記録がある" },
  { id: "pb-update",    name: "限界突破",       desc: "自己ベストを更新した" },
  { id: "comeback",     name: "おかえり",       desc: "7日以上空けて復帰の記録をした" },
  { id: "gold-part",    name: "ゴールド到達",   desc: "どれか1部位がゴールド帯に到達した" },
  { id: "bench-100",    name: "100kgクラブ",    desc: "ベンチプレスの推定1RMが100kgに到達した" },
];
