import { SONGS_URLS, NEW_SONG_RULE } from "./config.js";

const LONG2SHORT = { BASIC: "BAS", ADVANCED: "ADV", EXPERT: "EXP", MASTER: "MAS", ULTIMA: "ULT" };
export const norm = (t) => String(t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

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

  for (const s of list) {
    s.isNew = NEW_SONG_RULE.mode === "release"
      ? String(s.release ?? "") >= NEW_SONG_RULE.from
      : !!s.is_new;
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
