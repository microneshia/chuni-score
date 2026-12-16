// プレイ結果のラベル（クリアランプ・コンボ・フルチェイン）
// Firestore には users/{uid}.labels["曲ID|難易度"] = { clear, combo, chain } の形で保存する
// 種類は CHUNITHM-NET のアイコン画像 images/icon_*.png で実在を確認したもの

export const CLEAR_ORDER = ["FAILED", "CLEAR", "HARD", "BRAVE", "ABSOLUTE", "ABSOLUTE+", "CATASTROPHY"];
export const COMBO_ORDER = ["FC", "AJ", "AJC"];
export const CHAIN_ORDER = ["GOLD", "PLATINUM", "RAINBOW"];
export const COMBO_NAME = { FC: "FULL COMBO", AJ: "ALL JUSTICE", AJC: "ALL JUSTICE CRITICAL" };
export const CHAIN_NAME = { GOLD: "FULL CHAIN 金", PLATINUM: "FULL CHAIN プラチナ", RAINBOW: "FULL CHAIN 虹" };

// 初期の版でアイコン名のまま保存されたフルチェインを読み替える
const LEGACY_CHAIN = { fullchain2: "GOLD", fullchain: "PLATINUM", fullchain_r: "RAINBOW" };

const better = (order, a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a);
const pick = (order, a, b) => (a && b ? better(order, a, b) : a || b);

// a に b を重ねる。それぞれ良いほうを残す
export function mergeLabels(a = {}, b = {}) {
  const x = cleanLabels(a), y = cleanLabels(b);
  return cleanLabels({
    clear: pick(CLEAR_ORDER, x.clear, y.clear),
    combo: pick(COMBO_ORDER, x.combo, y.combo),
    chain: pick(CHAIN_ORDER, x.chain, y.chain),
  });
}

export function cleanLabels(l = {}) {
  const out = {};
  if (CLEAR_ORDER.includes(l?.clear)) out.clear = l.clear;
  if (COMBO_ORDER.includes(l?.combo)) out.combo = l.combo;
  const chain = LEGACY_CHAIN[l?.chain] ?? l?.chain;
  if (CHAIN_ORDER.includes(chain)) out.chain = chain;
  return out;
}

export const sameLabels = (a = {}, b = {}) =>
  ["clear", "combo", "chain"].every((k) => (a[k] || "") === (b[k] || ""));

export const hasLabels = (l) => !!(l && (l.clear || l.combo || l.chain));

// 表示用の小さなラベル群（HTML）
export function labelChips(raw, cls = "lb") {
  const l = cleanLabels(raw);
  if (!hasLabels(l)) return "";
  const chips = [];
  if (l.combo) chips.push(`<span class="${cls} ${cls}-${l.combo.toLowerCase()}" title="${COMBO_NAME[l.combo]}">${l.combo}</span>`);
  if (l.chain) chips.push(`<span class="${cls} ${cls}-chain-${l.chain.toLowerCase()}" title="${CHAIN_NAME[l.chain]}">CHAIN</span>`);
  if (l.clear) chips.push(`<span class="${cls} ${cls}-clear${l.clear === "FAILED" ? " is-failed" : ""}">${l.clear}</span>`);
  return chips.join("");
}
