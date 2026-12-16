// 枠の画像化。「枠」タブのカードと同じ見た目を canvas に描き、JPEG の Blob を返す。
// 色はサイトの今のテーマ（ライト／ダーク）の CSS 変数から読むので、画面と同じ配色になる。
import { rank, fmt, rateTier, RANK_CLASS, BEST_N, NEW_N } from "./rating.js";
import { cleanLabels } from "./labels.js";
import { jacketUrl } from "./config.js";

// ---- 寸法（画像上の px。実際の画像は SCALE 倍で描く）
const W = 1080, PAD = 40, COLS = 5, GAP = 16;
const TW = (W - PAD * 2 - GAP * (COLS - 1)) / COLS;   // カードの幅（ジャケットの一辺）
const META_H = 34, TITLE_H = 30;                        // ジャケットの下：スコア行・曲名行
const TH = TW + META_H + TITLE_H;                       // カードの高さ
const SCALE = 2;
// ジャケットは写真に近いので PNG だと 15MB ほどになる。JPEG にして X などに載せられる 3MB 前後に収める
const JPEG_Q = 0.92;

const F_NUM = '"Barlow Semi Condensed","M PLUS 2",sans-serif';
const F_BODY = '"M PLUS 2","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP",sans-serif';

// ---- 色（style.css と同じ値）
const RATE_COLOR = {
  gr: "#4be25a", or: "#ffc21a", re: "#ff5a6e", pu: "#ee5cee", br: "#f0913a",
  si: "#9fe6ff", go: "#ffd83a", pl: "#fff6dc",
  rb: ["#ff9977", "#e8ff5a", "#4dffc4", "#5ee8ff", "#d2a8ff"],
  kw: ["#ff4d8d", "#ffb020", "#3ddc84", "#38b6ff", "#b06bff"],
};
const RATE_EDGE = "#2a160e";
const RANK_STYLE = {
  d: { bg: "#8a8a8a", fg: "#fff" }, c: { bg: "#e8731a", fg: "#fff" },
  b: { bg: "#3cc7ee", fg: "#0b4a5c" }, a: { bg: "#f5b91c", fg: "#5c3600" },
  s: { bg: "#fbf3d6", fg: "#2756b8", ring: "#e6cf7a" },
  ss: { bg: "#fbf3d6", fg: "#5b6676", ring: "#c9ccd3" },
  sss: { bg: "#fbf3d6", fg: "#a06a00", ring: "#e0b44a" },
  sp: { bg: ["#ffd6e0", "#fff1b8", "#d4f5d4", "#cfe8ff", "#e6d6ff"], fg: "#2a2f6b", ring: "rgba(120,120,160,.25)" },
};
// ジャケットの上のラベル（暗い下地に明るい文字）
const LABEL_COLOR = { FC: "#8fe0a8", AJ: "#f1d38a", AJC: "#ffb48a", GOLD: "#f1d38a", PLATINUM: "#dfe6f0", RAINBOW: "#ffb48a" };

function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    bg: v("--bg"), panel: v("--panel"), sunk: v("--sunk"), line: v("--line"), fg: v("--fg"),
    soft: v("--fg-soft"), mut: v("--mut"), num: v("--num"), acc: v("--acc"), scrim: v("--scrim"),
    diff: { BAS: v("--BAS"), ADV: v("--ADV"), EXP: v("--EXP"), MAS: v("--MAS"), ULT: v("--ULT") },
  };
}

// ---- 読み込み
function loadImage(url) {
  return new Promise((done) => {
    if (!url) return done(null);
    const img = new Image();
    img.crossOrigin = "anonymous";   // これが無いと canvas を画像にできない
    const t = setTimeout(() => done(null), 10000);
    img.onload = () => { clearTimeout(t); done(img); };
    img.onerror = () => { clearTimeout(t); done(null); };
    img.src = url;
  });
}
// ページに表示済みの画像がキャッシュの都合で読めないことがあるので、そのときは URL を変えてもう一度
const loadJacket = async (url) => url ? (await loadImage(url)) ?? (await loadImage(url + "?cors=1")) : null;

async function loadFonts(text) {
  if (!document.fonts?.load) return;
  const faces = ['400 14px "M PLUS 2"', '700 14px "M PLUS 2"',
    '500 16px "Barlow Semi Condensed"', '600 16px "Barlow Semi Condensed"', '700 16px "Barlow Semi Condensed"'];
  await Promise.all(faces.map((f) => document.fonts.load(f, text).catch(() => null)));
}

// ---- 描画の部品
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function setFont(ctx, weight, size, family, spacing = 0) {
  ctx.font = `${weight} ${size}px ${family}`;
  if ("letterSpacing" in ctx) ctx.letterSpacing = `${spacing}px`;
}
function fitText(ctx, s, max) {
  if (ctx.measureText(s).width <= max) return s;
  const chars = [...s];
  while (chars.length && ctx.measureText(chars.join("") + "…").width > max) chars.pop();
  return chars.join("") + "…";
}
function hGradient(ctx, x, w, stops) {
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  return g;
}
// レートの数字：レート色の文字に濃いフチ
function drawRate(ctx, v100, x, y, size, align = "left") {
  const t = fmt(v100);
  setFont(ctx, 700, size, F_NUM);
  const w = ctx.measureText(t).width;
  const left = align === "right" ? x - w : x;
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.strokeStyle = RATE_EDGE;
  ctx.strokeText(t, left, y);
  const c = RATE_COLOR[rateTier(v100)];
  ctx.fillStyle = Array.isArray(c) ? hGradient(ctx, left, w, c) : c;
  ctx.fillText(t, left, y);
  return w;
}
// 小さな札（背景つきの文字）。幅を返す
function chip(ctx, text, x, y, { h, padX, bg, fg, ring, font, minW = 0, radius = 3, alpha = 1 }) {
  setFont(ctx, ...font);
  const w = Math.max(minW, ctx.measureText(text).width + padX * 2);
  ctx.save();
  ctx.globalAlpha = alpha;
  rr(ctx, x, y, w, h, radius);
  ctx.fillStyle = Array.isArray(bg) ? hGradient(ctx, x, w, bg) : bg;
  ctx.fill();
  if (ring) { ctx.lineWidth = 1; ctx.strokeStyle = ring; rr(ctx, x + .5, y + .5, w - 1, h - 1, radius); ctx.stroke(); }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  ctx.restore();
  ctx.textBaseline = "alphabetic";
  return w;
}
function drawNoImage(ctx, x, y, w, h, C) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = C.sunk; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.line; ctx.lineWidth = 1;
  for (let i = -h; i < w; i += 9) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + h, y); ctx.stroke(); }
  ctx.restore();
}
function drawCover(ctx, img, x, y, w, h) {
  const s = Math.max(w / img.width, h / img.height);
  const sw = w / s, sh = h / s;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

// ---- カード1枚（「枠」タブの .scard と同じ並び）
function drawCard(ctx, r, i, x, y, img, C) {
  const JH = TW - 3;   // ジャケット（下に難易度色の線 3px）
  ctx.save();
  rr(ctx, x, y, TW, TH, 8); ctx.fillStyle = C.panel; ctx.fill(); ctx.clip();
  if (img) drawCover(ctx, img, x, y, TW, JH); else drawNoImage(ctx, x, y, TW, JH, C);
  ctx.fillStyle = C.diff[r.diff] ?? C.line;
  ctx.fillRect(x, y + JH, TW, 3);
  ctx.restore();
  rr(ctx, x + .5, y + .5, TW - 1, TH - 1, 8); ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.stroke();

  // 左上の順位・右上の難易度
  chip(ctx, `#${i + 1}`, x + 7, y + 7, { h: 21, padX: 7, bg: C.scrim, fg: "#fff", font: [500, 14, F_NUM], radius: 4 });
  setFont(ctx, 700, 11.5, F_BODY, .7);
  const dw = ctx.measureText(r.diff).width + 12;
  chip(ctx, r.diff, x + TW - 7 - dw, y + 7, {
    h: 19, padX: 6, bg: r.diff === "ULT" ? "#1d1e22" : C.diff[r.diff], fg: "#fff",
    ring: r.diff === "ULT" ? "#c94a4a" : null, font: [700, 11.5, F_BODY, .7],
  });

  // 右下のレート
  setFont(ctx, 700, 18, F_NUM);
  const rw = ctx.measureText(fmt(r.r100)).width + 16;
  const ry = y + JH - 7 - 25;
  rr(ctx, x + TW - 7 - rw, ry, rw, 25, 4); ctx.fillStyle = C.scrim; ctx.fill();
  drawRate(ctx, r.r100, x + TW - 7 - 8, ry + 19, 18, "right");

  // 左下のラベル（入りきらなければ上に折り返す）
  const l = cleanLabels(r.labels);
  const chips = [];
  if (l.combo) chips.push({ t: l.combo, c: LABEL_COLOR[l.combo] });
  if (l.chain) chips.push({ t: "CHAIN", c: LABEL_COLOR[l.chain] });
  if (l.clear) chips.push({ t: l.clear, c: "#fff", a: l.clear === "FAILED" ? .6 : 1 });
  const maxW = TW - 14 - rw - 6, LH = 19;
  const font = [700, 11, F_BODY, .55];
  setFont(ctx, ...font);
  const rows = [[]]; let lw = 0;
  for (const c of chips) {
    const w = ctx.measureText(c.t).width + 12;
    if (lw && lw + 3 + w > maxW) { rows.unshift([]); lw = 0; }
    rows[0].push({ ...c, w }); lw += (lw ? 3 : 0) + w;
  }
  rows.reverse().forEach((row, k) => {   // 下の段から描く
    let cx = x + 7;
    const cy = y + JH - 7 - LH - k * (LH + 3);
    for (const c of row) {
      chip(ctx, c.t, cx, cy, { h: LH, padX: 6, bg: C.scrim, fg: c.c, font, alpha: c.a ?? 1 });
      cx += c.w + 3;
    }
  });

  // スコア・ランク・譜面定数
  const my = y + TW + 24;
  setFont(ctx, 600, 19, F_NUM);
  ctx.fillStyle = C.num; ctx.textAlign = "left";
  const s = r.score.toLocaleString("ja-JP");
  ctx.fillText(s, x + 11, my);
  const rk = rank(r.score), st = RANK_STYLE[RANK_CLASS[rk]];
  chip(ctx, rk, x + 11 + ctx.measureText(s).width + 6, my - 15, { h: 19, padX: 2, minW: 46, bg: st.bg, fg: st.fg, ring: st.ring, font: [700, 12, F_BODY, .4] });
  ctx.textAlign = "right"; ctx.fillStyle = C.mut;
  let cx = x + TW - 11;
  if (r.unknown) { setFont(ctx, 500, 12, F_NUM); ctx.fillText("?", cx, my); cx -= ctx.measureText("?").width + 1; }
  setFont(ctx, 500, 17, F_NUM);
  ctx.fillText(r.constVal.toFixed(1), cx, my);

  // 曲名
  setFont(ctx, 400, 14, F_BODY);
  ctx.textAlign = "left"; ctx.fillStyle = C.soft;
  ctx.fillText(fitText(ctx, r.song.title, TW - 22), x + 11, y + TW + META_H + 17);
}

function drawStat(ctx, label, v100, x, y, C) {
  setFont(ctx, 400, 14, F_BODY, .5);
  ctx.fillStyle = C.mut; ctx.textAlign = "left";
  ctx.fillText(label, x, y);
  drawRate(ctx, v100, x, y + 34, 28);
}

function sectionHeight(n) {
  const rows = Math.max(1, Math.ceil(n / COLS));
  return 52 + rows * TH + (rows - 1) * GAP;
}

/**
 * 枠の画像を作る。
 * @param {{ name: string, frames: object, date?: Date }} p frames は computeFrames() の結果
 * @returns {Promise<{ blob: Blob, missing: number }>} missing はジャケットを読めなかった曲の数
 */
export async function renderFrameImage({ name, frames: f, date = new Date() }) {
  const C = themeColors();
  const list = [...f.best, ...f.neu];
  await loadFonts(name + list.map((r) => r.song.title).join("") + "0123456789.,#?+ABCDEFGHIJKLMNOPQRSTUVWXYZ枠平均ボーダー新曲ベストレート");
  const imgs = await Promise.all(list.map((r) => loadJacket(jacketUrl(r.song.jacket))));
  const missing = imgs.filter((i, k) => !i && list[k].song.jacket).length;

  const HEAD = 236;
  const H = PAD + HEAD + sectionHeight(f.best.length) + 28 + sectionHeight(f.neu.length) + PAD;
  const canvas = document.createElement("canvas");
  canvas.width = W * SCALE; canvas.height = Math.ceil(H * SCALE);
  const ctx = canvas.getContext("2d");
  ctx.scale(SCALE, SCALE);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

  // ---- 見出し：サイト名・日付・名前・レート
  let y = PAD;
  setFont(ctx, 700, 22, F_BODY);
  ctx.fillStyle = C.fg; ctx.textAlign = "left";
  ctx.fillText("chuni-score", PAD, y + 22);
  const bw = ctx.measureText("chuni-score").width;
  ctx.fillStyle = C.acc; ctx.beginPath(); ctx.arc(PAD + bw + 7, y + 19, 3, 0, Math.PI * 2); ctx.fill();
  setFont(ctx, 500, 18, F_NUM, .3);
  ctx.fillStyle = C.mut; ctx.textAlign = "right";
  ctx.fillText(date.toLocaleDateString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit" }), W - PAD, y + 22);

  y += 48;
  setFont(ctx, 700, 40, F_BODY);
  ctx.fillStyle = C.fg; ctx.textAlign = "left";
  ctx.fillText(fitText(ctx, name, W - PAD * 2 - 330), PAD, y + 50);
  setFont(ctx, 600, 15, F_BODY, 2.5);
  ctx.fillStyle = C.mut; ctx.textAlign = "right";
  ctx.fillText("RATING", W - PAD, y + 8);
  drawRate(ctx, f.total, W - PAD, y + 66, 64, "right");

  // 4つの数字をまとめた帯
  y += 92;
  rr(ctx, PAD + .5, y + .5, W - PAD * 2 - 1, 84, 10);
  ctx.fillStyle = C.panel; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = C.line; ctx.stroke();
  const cw = (W - PAD * 2) / 4;
  [["ベスト枠平均", f.bestAvg], ["新曲枠平均", f.newAvg], ["ベスト枠ボーダー", f.bestBorder], ["新曲枠ボーダー", f.newBorder]]
    .forEach(([l, v], k) => drawStat(ctx, l, v, PAD + 22 + cw * k, y + 32, C));
  y = PAD + HEAD;

  // ---- ベスト枠・新曲枠
  const section = (title, rows, max, offset) => {
    setFont(ctx, 700, 24, F_BODY);
    ctx.fillStyle = C.fg; ctx.textAlign = "left";
    ctx.fillText(title, PAD, y + 26);
    const tw = ctx.measureText(title).width;
    setFont(ctx, 500, 18, F_NUM);
    ctx.fillStyle = C.mut;
    ctx.fillText(`${rows.length}/${max}`, PAD + tw + 10, y + 26);
    y += 52;
    if (!rows.length) {
      setFont(ctx, 400, 16, F_BODY); ctx.fillText("データがありません", PAD, y + 30);
    }
    rows.forEach((r, i) => {
      const cx = PAD + (i % COLS) * (TW + GAP), cy = y + Math.floor(i / COLS) * (TH + GAP);
      drawCard(ctx, r, i, cx, cy, imgs[offset + i], C);
    });
    const n = Math.max(1, Math.ceil(rows.length / COLS));
    y += n * TH + (n - 1) * GAP;
  };
  section("ベスト枠", f.best, BEST_N, 0);
  y += 28;
  section("新曲枠", f.neu, NEW_N, f.best.length);

  const blob = await new Promise((ok, ng) => canvas.toBlob((b) => (b ? ok(b) : ng(new Error("画像を作れませんでした"))), "image/jpeg", JPEG_Q));
  return { blob, missing };
}
