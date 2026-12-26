import { SONGS_URLS, NEW_SONG_RULE } from "./config.js";

const LONG2SHORT = { BASIC: "BAS", ADVANCED: "ADV", EXPERT: "EXP", MASTER: "MAS", ULTIMA: "ULT" };
export const norm = (t) => String(t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

// 新曲枠に入る最初の配信日。いちばん新しい曲と同じバージョンの曲のうち、最も早い配信日を開始日とみなす。
// バージョン名がまだ付いていない追加直後の曲も、配信日で比べれば正しく新曲枠に入る。
// 空文字のバージョン名は「不明」とみなす（配信元では初代の曲が空文字なので、混ざると 2015 年まで遡ってしまう）
function versionStart(list) {
  let latest = null;
  for (const s of list) if (s.version && s.release && (!latest || s.release > latest.release)) latest = s;
  if (!latest) return null;
  return list.reduce((d, s) => (s.version === latest.version && s.release && s.release < d ? s.release : d), latest.release);
}

// バージョン名の無いデータ（API を直接読んだとき）では、前にこの端末で求めた開始日と設定の from のうち、新しいほうを使う
const FROM_KEY = "chuni-new-from";
export function newSongsFrom(list, rule = NEW_SONG_RULE) {
  if (rule.mode !== "version") return rule.from;
  const start = versionStart(list);
  try {
    if (start) localStorage.setItem(FROM_KEY, start);
    else {
      const saved = localStorage.getItem(FROM_KEY);
      if (saved > rule.from) return saved;
    }
  } catch (e) { /* 保存や読み出しができなくても判定は続ける */ }
  return start ?? rule.from;
}

export async function loadSongs() {
  let data, lastErr;
  for (const u of SONGS_URLS) {
    try {
      const r = await fetch(u, { cache: "no-cache" });
      if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
      data = await r.json();
      break;
    } catch (e) { lastErr = e; }
  }
  if (!data) throw lastErr ?? new Error("songs.json を取得できませんでした");

  const list = Array.isArray(data) ? data : data.songs;
  const byId = new Map(), byTitle = new Map(), byNorm = new Map(), byJacket = new Map(), byIdx = new Map(), charts = [];
  const push = (m, k, v) => (m.get(k) ?? m.set(k, []).get(k)).push(v);

  const newFrom = newSongsFrom(list);
  for (const s of list) {
    s.isNew = String(s.release ?? "") >= newFrom;
    s.c = {};
    for (const [L, S] of Object.entries(LONG2SHORT)) {
      const ch = s.charts?.[L];
      if (ch && typeof ch.const === "number") {
        s.c[S] = { constVal: ch.const, unknown: !!ch.is_const_unknown };
        charts.push({ song: s, diff: S, constVal: ch.const, unknown: !!ch.is_const_unknown });
      }
    }
    if (!Object.keys(s.c).length) continue; // WORLD'S END のみの曲などは対象外
    byId.set(s.id, s);
    if (s.jacket) byJacket.set(String(s.jacket).toLowerCase(), s);
    if (s.official_idx != null) byIdx.set(String(s.official_idx), s);
    push(byTitle, s.title, s);
    push(byNorm, norm(s.title), s);
  }

  // CHUNITHM-NET の曲名 → 候補曲（その難易度の譜面を持つもの）
  function find(title, diff) {
    let c = (byTitle.get(title) ?? []).filter((s) => s.c[diff]);
    if (!c.length) c = (byNorm.get(norm(title)) ?? []).filter((s) => s.c[diff]);
    return c;
  }
  // CHUNITHM-NET から来た手がかり（{ j: ジャケットID } か { i: 公式の曲番号 }）で曲を特定する。その難易度が無ければ null
  function findRef(ref, diff) {
    const s = ref?.j ? byJacket.get(String(ref.j).toLowerCase()) : ref?.i != null ? byIdx.get(String(ref.i)) : null;
    return s && s.c[diff] ? s : null;
  }
  function search(q, limit = 30) {
    const n = norm(q);
    if (!n) return [];
    const out = [];
    for (const s of byId.values()) {
      if (norm(s.title).includes(n) || norm(s.reading).includes(n) || norm(s.artist).includes(n)) {
        out.push(s);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
  return { list, byId, charts, find, findRef, search };
}
