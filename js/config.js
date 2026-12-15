// ===== ここだけ自分の環境に合わせて編集 =====

// Firebase コンソール → プロジェクトの設定 → マイアプリ(ウェブ) に表示される値を貼り付け
export const firebaseConfig = {
  apiKey: "AIzaSyBZPwc2aSnkYGpwbMb3HssOOKHE5HSSXJc",
  authDomain: "chuni-score.firebaseapp.com",
  projectId: "chuni-score",
  storageBucket: "chuni-score.firebasestorage.app",
  messagingSenderId: "571051033437",
  appId: "1:571051033437:web:8a59a7d7717945c9f11eb4"
};

// 楽曲マスタ。GitHub Actions が毎日 data/songs.json に保存する。無ければ API を直接読む
export const SONGS_URLS = [
  "./data/songs.json",
  "https://static.chunisupport.net/v1/songs.json",
];

// ジャケット画像URL（songs.json の jacket フィールド = 画像ID から組み立てる）
// chunisupport.net/songs のジャケット画像を長押し/右クリック →「画像アドレスをコピー」で
// 実際の形式を確認し、違っていたらこの1行だけ直してください。
export const jacketUrl = (jacket) =>
  jacket ? `https://image.chunisupport.net/jackets/chunithm/${jacket}.webp` : "";

// 新曲判定
//   { mode: "api" }                         → songs.json の is_new をそのまま使う
//   { mode: "release", from: "2026-10-01" } → 配信日がこの日以降の曲を新曲扱い
export const NEW_SONG_RULE = { mode: "api" };

// 目標レートの初期値（各自の設定画面で変更可）
export const DEFAULT_TARGET = 16.5;
