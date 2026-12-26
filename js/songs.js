import { SONGS_URLS, NEW_SONG_RULE, SDVX_MAP_URL, sdvxUrl } from "./config.js";

const LONG2SHORT = { BASIC: "BAS", ADVANCED: "ADV", EXPERT: "EXP", MASTER: "MAS", ULTIMA: "ULT" };
export const norm = (t) => String(t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

// 楽曲データの読みは「濁点なし・小さい字は大きく・ー はウ」のカタカナなので、検索の言葉も同じ形にそろえる
const BIG = { ァ: "ア", ィ: "イ", ゥ: "ウ", ェ: "エ", ォ: "オ", ッ: "ツ", ャ: "ヤ", ュ: "ユ", ョ: "ヨ", ヮ: "ワ", ー: "ウ" };
const yomi = (t) => norm(t).normalize("NFD").replace(/[\u3099\u309a]/g, "")
  .replace(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
  .replace(/[ァィゥェォッャュョヮー]/g, (c) => BIG[c]).replace(/[^\p{L}\p{N}]/gu, "");

// 曲名・読み・アーティストのどれかに言葉を含むかを調べる関数を返す。言葉が空なら null
export function songMatcher(q) {
  const n = norm(q);
  if (!n) return null;
  const y = (/[ぁ-ゖァ-ヺ]/.test(n) && yomi(n)) || n;
  return (s) => s.find.includes(n) || s.yomi.includes(y);
}

// 現行バージョンの開始日（新曲枠に入る最初の配信日）を、曲ごとのバージョン名と配信日から求める。
// 配信日で区切るので、バージョン名がまだ付いていない追加直後の曲も正しく新曲枠に入る。
// 1曲の記入ミスで全体がずれないように、次のように決める
// ・現行バージョン ＝ 配信日の中央値がいちばん新しいバージョン
// ・開始日 ＝ 1つ前のバージョンとの境目として、食い違う曲がいちばん少ない日
// 空文字のバージョン名は「不明」とみなす（配信元では初代の曲が空文字になっている）
function versionStart(list) {
  const by = new Map();
  for (const s of list) if (s.version && s.release) (by.get(s.version) ?? by.set(s.version, []).get(s.version)).push(s.release);
  const mid = (d) => d[d.length >> 1];
  const vers = [...by.values()].map((d) => d.sort()).sort((x, y) => (mid(x) < mid(y) ? -1 : mid(x) > mid(y) ? 1 : 0));
  const cur = vers.at(-1), prev = vers.at(-2) ?? [];
  if (!cur) return null;
  let start = null, min = Infinity;
  for (const d of new Set(cur)) {
    const miss = cur.filter((x) => x < d).length + prev.filter((x) => x >= d).length;
    if (miss <= min) { min = miss; start = d; }
  }
  return start;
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

// 譜面保管所の対応表 { 曲ID: "02095 EMU" }。無くてもサイトは動くので、読めないときは空にする
const SDVX_DIFF = { ADV: ["A", "adv"], EXP: ["E", "exp"], MAS: ["M", "mst"], ULT: ["U", "ult"] };
async function loadSdvx() {
  try {
    const r = await fetch(SDVX_MAP_URL, { cache: "no-cache" });
    return r.ok ? await r.json() : {};
  } catch (e) { return {}; }
}

export async function loadSongs() {
  const sdvxReady = loadSdvx();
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
        s.c[S] = { constVal: ch.const, unknown: !!ch.is_const_unknown, notes: ch.notes > 0 ? ch.notes : null };
        charts.push({ song: s, diff: S, constVal: ch.const, unknown: !!ch.is_const_unknown });
      }
    }
    if (!Object.keys(s.c).length) continue; // WORLD'S END のみの曲などは対象外
    s.find = `${norm(s.title)}\n${norm(s.artist)}`;
    s.yomi = yomi(s.reading);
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
    const match = songMatcher(q), out = [];
    if (!match) return out;
    for (const s of byId.values()) {
      if (match(s)) {
        out.push(s);
        if (out.length >= limit) break;
      }
    }
    return out;
  }
  // 譜面保管所の譜面ページ。無い難易度は null
  const sdvx = await sdvxReady;
  function chartUrl(songId, diff) {
    const m = /^(\d{5}) ([AEMU]+)$/.exec(sdvx[songId] ?? ""), d = SDVX_DIFF[diff];
    return m && d && m[2].includes(d[0]) ? sdvxUrl(m[1], d[1]) : null;
  }
  return { list, byId, charts, find, findRef, search, chartUrl };
}
