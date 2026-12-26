// 譜面の絞り込み。画面（DOM）には触らないので、ほかの画面からも使える
import { DIFFS, rank } from "./rating.js";
import { cleanLabels, COMBO_ORDER } from "./labels.js";
import { songMatcher } from "./songs.js";

// 記録の区分。未登録も区分のひとつとして扱う
export const RANK_STEPS = [["none", "未登録"], ["low", "S未満"], ...["S", "S+", "SS", "SS+", "SSS", "SSS+"].map((r) => [r, r])];
export const rankStep = (score) => (score == null ? "none" : score < 975000 ? "low" : rank(score));

// 「-」付きは未達成（未登録の譜面も含む）
export const COMBO_FILTERS = [["", "指定なし"], ["FC", "FULL COMBO 以上"], ["AJ", "ALL JUSTICE 以上"], ["AJC", "ALL JUSTICE CRITICAL"],
  ["-FC", "FULL COMBO 未達成"], ["-AJ", "ALL JUSTICE 未達成"]];

// diffs と ranks は空なら「すべて」。min と max は入力欄の文字のまま持つ（空なら指定なし）
// ver は ""（すべて）・"new"（新曲枠の対象）・"v:バージョン名"（"v:" だけなら無印）
export const emptyFilter = () => ({ q: "", diffs: [], ranks: [], min: "", max: "", combo: "", genre: "", ver: "" });

const bound = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

// rows: [{ song, diff, constVal, score（未登録は null）, isNew, labels }]
export function filterRows(rows, f) {
  const match = songMatcher(f.q);
  let lo = bound(f.min), hi = bound(f.max);
  if (lo != null && hi != null && lo > hi) [lo, hi] = [hi, lo];
  const not = f.combo.startsWith("-"), combo = COMBO_ORDER.indexOf(not ? f.combo.slice(1) : f.combo);
  return rows.filter((r) =>
    (!f.played || r.score != null) &&   // played: 登録済みの譜面だけ（省略できる）
    (!f.diffs.length || f.diffs.includes(r.diff)) &&
    (lo == null || r.constVal >= lo) && (hi == null || r.constVal <= hi) &&
    (!f.ranks.length || f.ranks.includes(rankStep(r.score))) &&
    (combo < 0 || (COMBO_ORDER.indexOf(cleanLabels(r.labels).combo) >= combo) !== not) &&
    (!f.genre || r.song.genre === f.genre) &&
    (!f.ver || (f.ver === "new" ? r.isNew : verKey(r.song) === f.ver)) &&
    (!match || match(r.song)));
}

// バージョン名の無い曲は無印。ただし追加直後でまだ名前が付いていない曲（新曲枠の対象）は、どのバージョンにも入れない
const verKey = (s) => (s.version ? `v:${s.version}` : s.isNew ? null : "v:");

// 選択肢に出すジャンルと、新しい順のバージョン（配信日の中央値で並べ、1曲の記入ミスで順番が変わらないようにする）
export function filterChoices(songs) {
  const genres = new Set(), by = new Map();
  for (const s of songs) {
    if (s.genre) genres.add(s.genre);
    const k = verKey(s);
    if (k) (by.get(k) ?? by.set(k, []).get(k)).push(String(s.release ?? ""));
  }
  const mid = (d) => d.sort()[d.length >> 1];
  const vers = [...by].map(([k, d]) => [k, mid(d)]).sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0));
  // バージョン名がまったく無いデータ（API を直接読んだとき）では、全曲が無印に見えてしまうので選択肢を出さない
  return { genres: [...genres], vers: vers.some(([k]) => k !== "v:") ? vers.map(([k]) => [k, k.slice(2) || "無印"]) : [] };
}

// 選ぶ・外すを切り替える。並びは DIFFS や RANK_STEPS の順にそろえる
export function toggle(list, v) {
  const order = [...DIFFS, ...RANK_STEPS.map(([k]) => k)];
  return (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
