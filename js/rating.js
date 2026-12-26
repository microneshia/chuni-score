// レート計算（Excel「ベスト枠」シートの数式を移植）。値はすべて 0.01 単位の整数で扱う
export const DIFFS = ["BAS", "ADV", "EXP", "MAS", "ULT"];
export const DIFF_LONG = { BAS: "BASIC", ADV: "ADVANCED", EXP: "EXPERT", MAS: "MASTER", ULT: "ULTIMA" };
export const BEST_N = 30, NEW_N = 20;

export const c100 = (c) => Math.round(c * 100);

export function rate100(constVal, s) {
  const c = c100(constVal);
  let r;
  if (s >= 1009000) r = c + 215;
  else if (s >= 1007500) r = c + 200 + (s - 1007500) / 100;
  else if (s >= 1005000) r = c + 150 + (s - 1005000) / 50;
  else if (s >= 1000000) r = c + 100 + (s - 1000000) / 100;
  else if (s >= 990000) r = c + 60 + (s - 990000) / 250;
  else if (s >= 975000) r = c + (s - 975000) / 250;
  // 900,000（A：定数-5.00）〜 975,000（S：定数）は 150 点ごとに +0.01（AAA で定数-1.67、AA で定数-3.34）
  else if (s >= 900000) r = c - 500 + (s - 900000) / 150;
  // 800,000（BBB：(定数-5)/2）〜 900,000（A：定数-5）は直線
  else if (s >= 800000) r = (c - 500) / 2 + ((c - 500) / 2) * (s - 800000) / 100000;
  // 500,000（C：0）〜 800,000（BBB）は直線
  else if (s >= 500000) r = ((c - 500) / 2) * (s - 500000) / 300000;
  else r = 0;
  return Math.max(0, Math.floor(r + 1e-9));
}

export function rank(s) {
  const T = [[1009000, "SSS+"], [1007500, "SSS"], [1005000, "SS+"], [1000000, "SS"], [990000, "S+"],
    [975000, "S"], [950000, "AAA"], [925000, "AA"], [900000, "A"], [800000, "BBB"], [700000, "BB"],
    [600000, "B"], [500000, "C"]];
  for (const [b, n] of T) if (s >= b) return n;
  return "D";
}

// レートの色の段階（v100 は 0.01 単位）。色そのものは style.css の .rc-* と frameimage.js にある
export const RATE_TIERS = [[1700, "kw"], [1600, "rb"], [1525, "pl"], [1450, "go"], [1325, "si"], [1200, "br"],
  [1000, "pu"], [700, "re"], [400, "or"], [-Infinity, "gr"]];
export const rateTier = (v100) => RATE_TIERS.find(([b]) => v100 >= b)[1];

// ランクの札の色分け。S・SS・SSS は文字色で見分ける（色は style.css の .rk-* と frameimage.js）
export const RANK_CLASS = { "SSS+": "sp", SSS: "sss", "SS+": "ss", SS: "ss", "S+": "s", S: "s",
  AAA: "a", AA: "a", A: "a", BBB: "b", BB: "b", B: "b", C: "c", D: "d" };

export function levelLabel(c) {
  if (c == null) return "";
  const i = Math.floor(c);
  if (c >= 7 && c - i >= 0.5) return `${i}+`;
  return `${i}`;
}

const GENRE_SHORT = { "POPS & ANIME": "P&A", "niconico": "nico", "東方Project": "東方", "VARIETY": "VAR",
  "イロドリミドリ": "イロ", "ゲキマイ": "撃舞", "ORIGINAL": "ORI" };
export const genreShort = (g) => GENRE_SHORT[g] ?? g ?? "";

export const fmt = (v100) => (v100 / 100).toFixed(2);

// 指定レート(0.01単位)以上になる最小スコア。届かなければ null
export function scoreFor(constVal, target100) {
  if (rate100(constVal, 1010000) < target100) return null;
  let lo = 0, hi = 1010000;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (rate100(constVal, m) >= target100) hi = m; else lo = m + 1;
  }
  return lo;
}

// 失点を JUSTICE の個数で数える。理論値 1,010,000 から、JUSTICE は1個で 10,000÷ノーツ数、ATTACK は JUSTICE 51個分、MISS は101個分下がる。
// どの失点も JUSTICE の整数倍で、スコアは小数点以下を切り捨てた値なので、スコアから個数がちょうど求まる
export const ATTACK_J = 51, MISS_J = 101;
export const justiceLoss = (notes, score) => Math.floor(((1010000 - score) * notes) / 10000);

// rows: [{key, song, diff, constVal, score, isNew}] → ベスト枠・新曲枠・合計
export function computeFrames(rows) {
  const withRate = rows.map((r) => ({ ...r, r100: rate100(r.constVal, r.score) }))
    .sort((a, b) => b.r100 - a.r100 || b.score - a.score);
  const best = withRate.filter((r) => !r.isNew).slice(0, BEST_N);
  const neu = withRate.filter((r) => r.isNew).slice(0, NEW_N);
  const sumB = best.reduce((a, r) => a + r.r100, 0);
  const sumN = neu.reduce((a, r) => a + r.r100, 0);
  return {
    all: withRate, best, neu,
    bestAvg: Math.floor(sumB / BEST_N), newAvg: Math.floor(sumN / NEW_N),
    total: Math.floor((sumB + sumN) / (BEST_N + NEW_N)),
    bestBorder: best.length >= BEST_N ? best[BEST_N - 1].r100 : 0,
    newBorder: neu.length >= NEW_N ? neu[NEW_N - 1].r100 : 0,
  };
}

// 目標レートに必要な各枠平均（Excel「16.50に必要」）
export function needForTarget(target, f) {
  const t = c100(target);
  return {
    best: Math.floor((t * 5 - f.newAvg * 2) / 3),
    neu: Math.floor((t * 5 - f.bestAvg * 3) / 2),
  };
}
