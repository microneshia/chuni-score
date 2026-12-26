// 「提案」の計算。目標スコアを取るとレートが上がる譜面を探す。画面（DOM）には触らない
import { rate100, rank, c100, BEST_N, NEW_N } from "./rating.js";

export const GOAL_RANKS = [["SSS+", 1009000], ["SSS", 1007500], ["SS+", 1005000], ["SS", 1000000], ["S+", 990000], ["S", 975000]];
export const DEFAULT_GOAL = 1007500;
export const validGoal = (n) => Number.isInteger(n) && n > 0 && n <= 1010000;
// 目標の呼び名。ランクちょうどの点ならランク名、それ以外は点数
export const goalLabel = (goal) => (GOAL_RANKS.some(([, s]) => s === goal) ? rank(goal) : `${goal.toLocaleString("ja-JP")} 点`);

const CAP_NTH = 3;   // 未登録の譜面に出す定数の上限は、目標を取れた譜面のうち定数が何番目に高いものにするか
const bound = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

// 目標を取れそうな定数の上限。取れた譜面が少ないときは、目標のレートが今の枠の平均と並ぶ定数で代える。記録が無ければ null
function autoCap(frames, goal) {
  const done = frames.all.filter((r) => r.score >= goal).map((r) => r.constVal).sort((a, b) => b - a);
  if (done.length >= CAP_NTH) return { cap: done[CAP_NTH - 1], by: "done" };
  const top = frames.best.length ? frames.best : frames.neu;
  if (!top.length) return { cap: null, by: "none" };
  const avg = top.reduce((a, r) => a + r.r100, 0) / top.length;
  let cap = null;
  for (let c = 10; c <= 160 && rate100(c / 10, goal) <= avg; c++) cap = c / 10;
  return { cap, by: cap == null ? "none" : "avg" };
}

// charts: 全譜面、frames: computeFrames の結果。min・max は入力欄の文字のまま（空なら自動）、diff は空ならすべて
// gain は、その譜面だけ目標を取ったときに増える枠の合計（0.01 単位。÷50 で合計レートの上がり幅）
export function suggest({ charts, frames, goal, isNew, diff = "", min = "", max = "" }) {
  const frame = isNew ? frames.neu : frames.best, size = isNew ? NEW_N : BEST_N;
  const border = isNew ? frames.newBorder : frames.bestBorder;   // 枠が埋まっていなければ 0
  const mine = new Map(frames.all.map((r) => [r.key, r])), inFrame = new Set(frame.map((r) => r.key));
  const auto = autoCap(frames, goal);
  let lo = bound(min), hi = bound(max);
  if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];
  const over = hi == null && lo != null && auto.cap != null && lo > auto.cap;   // 自動の上限より高い下限が入れられたら、上限なしにする
  const cap = hi ?? (over ? null : auto.cap);
  const within = (c, a, b) => (a == null || c100(c) >= c100(a)) && (b == null || c100(c) <= c100(b));

  const near = [], fresh = [];
  let minFresh = null;   // レートが上がる未登録の譜面の、いちばん低い定数（上限を超えるものも含む）
  for (const ch of charts) {
    if (ch.song.isNew !== isNew || (diff && ch.diff !== diff)) continue;
    const key = `${ch.song.id}|${ch.diff}`, cur = mine.get(key);
    if (cur && cur.score >= goal) continue;
    const r100 = rate100(ch.constVal, goal);
    const gain = r100 - (inFrame.has(key) ? cur.r100 : border);
    if (gain <= 0) continue;
    const row = { ...ch, key, score: cur?.score ?? null, r100, gain };
    if (cur) {
      if (within(ch.constVal, lo, hi)) near.push({ ...row, left: goal - cur.score });
    } else {
      if (minFresh == null || ch.constVal < minFresh) minFresh = ch.constVal;
      if (within(ch.constVal, lo, cap)) fresh.push(row);
    }
  }
  near.sort((a, b) => a.left - b.left || b.gain - a.gain);
  fresh.sort((a, b) => b.gain - a.gain || b.constVal - a.constVal);
  return { near, fresh, border, cap, capBy: hi != null ? "input" : over ? "over" : auto.by, autoCap: auto.cap, minFresh, count: frame.length, size };
}

// 合計レートの上がり幅。1曲ぶんは小さいので、小数4桁まで出す（0.01 ÷ 50 = 0.0002 刻み）
export const gainText = (gain) => `+${(gain / 5000).toFixed(4)}`;
