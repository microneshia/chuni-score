// ===== 環境ごとの設定 =====

// Firebase コンソール → プロジェクトの設定 → マイアプリ(ウェブ) の値
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBZPwc2aSnkYGpwbMb3HssOOKHE5HSSXJc",
  authDomain: "chuni-score.firebaseapp.com",
  projectId: "chuni-score",
  storageBucket: "chuni-score.firebasestorage.app",
  messagingSenderId: "571051033437",
  appId: "1:571051033437:web:8a59a7d7717945c9f11eb4"
};

// 楽曲マスタ。GitHub Actions が1日3回 data/songs.json に保存する。無ければ API を直接読む
export const SONGS_URLS = [
  "./data/songs.json",
  "https://static.chunisupport.net/v1/songs.json",
];

// ジャケット画像URL（songs.json の jacket フィールド = 画像ID から組み立てる）
export const jacketUrl = (jacket) =>
  jacket ? `https://image.chunisupport.net/jackets/chunithm/${jacket}.webp` : "";

// 譜面保管所の譜面ページ。曲番号と難易度の対応は data/sdvx.json（GitHub Actions が1日1回作る）
export const SDVX_MAP_URL = "./data/sdvx.json";
export const SDVX_TOP = "https://sdvx.in/chunithm.html";
export const sdvxUrl = (id, diff) => `https://sdvx.in/chunithm/_/viewer.php?id=${id}&diff=${diff}`;

// 新曲枠の判定
//   mode: "version" → 現行バージョンの開始日以降に配信された曲を新曲枠に入れる（バージョンアップにも自動で対応）。
//                     songs.json にバージョン名が無いときだけ、前回その端末で求めた開始日か from の、新しいほうで代用する
//   mode: "release" → いつも、from の日以降に配信された曲を新曲枠に入れる
// ※ songs.json の is_new は「直近の更新で追加された曲」の印で、新曲枠の対象とは違うので使わない
export const NEW_SONG_RULE = { mode: "version", from: "2026-12-10" };

// 目標レートの初期値（各自の設定画面で変更可）
export const DEFAULT_TARGET = 16.5;
