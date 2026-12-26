// 譜面保管所（sdvx.in）の曲番号を data/songs.json の曲と対応づけて、data/sdvx.json に保存する。
//   形式: { "曲ID": "02095 EMU" }  … 番号と、譜面ページがある難易度（A=ADV E=EXP M=MAS U=ULT）
// 譜面保管所の JSON は他サイトのページから直接は読めないので、GitHub Actions で1日1回ここで作る。
// 取得できなかったときや、件数が急に減ったときは、前回のファイルをそのまま残す。
//   使い方: node .github/scripts/update-sdvx.mjs
import fs from "node:fs";

const BASE = "https://sdvx.in/chunithm/_/json/";
const OUT = "data/sdvx.json";

const norm = (t) => String(t ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
const loose = (t) => norm(t).replace(/[^\p{L}\p{N}]/gu, "") || norm(t);   // 記号の違いを無視した曲名
const notesOf = (o) => Object.values(o ?? {}).reduce((a, v) => a + (Number(v) || 0), 0);

// 無いファイルを開くとトップページの HTML が（200 で）返ってくるので、そのときは null にする。
// 通信やサーバーのエラーは「一覧の終わり」と取り違えないように例外にして、前回のファイルを残す
async function load(name) {
  const r = await fetch(BASE + name, { signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  const t = await r.text();
  return t.trimStart().startsWith("[") ? JSON.parse(t) : null;
}

const byId = new Map();
const add = (list) => { for (const s of list ?? []) if (/^\d{5}$/.test(s.id) && s.title && !byId.has(s.id)) byId.set(s.id, s); };
for (let i = 1; i <= 20; i++) {
  const list = await load(`songs${String(i).padStart(2, "0")}.json`);
  if (!list) break;
  add(list);
}
add(await load("songs_del.json"));   // 削除曲。今の曲と同じ番号なら、今の曲のほうを使う

const group = (key) => {
  const m = new Map();
  for (const s of byId.values()) (m.get(key(s.title)) ?? m.set(key(s.title), []).get(key(s.title))).push(s);
  return m;
};
const exact = group(norm), rough = group(loose);

// 曲名で探し、MASTER のノーツ数で別の曲でないことを確かめる。決めきれないときは null
function find(song) {
  const notes = song.charts?.MASTER?.notes;
  const artist = (s) => loose(s.artist) === loose(song.artist);
  const c = (exact.get(norm(song.title)) ?? rough.get(loose(song.title)) ?? []).filter((s) => {
    const n = notesOf(s.mst);
    return notes && n ? Math.abs(notes - n) <= 5 : artist(s);
  });
  if (c.length <= 1) return c[0] ?? null;
  const a = c.filter(artist);
  return a.length === 1 ? a[0] : null;
}

const DIFFS = [["ADVANCED", "adv", "A"], ["EXPERT", "exp", "E"], ["MASTER", "mst", "M"], ["ULTIMA", "ult", "U"]];
const out = {};
const songs = JSON.parse(fs.readFileSync("data/songs.json", "utf8")).songs;
for (const song of songs) {
  const s = find(song);
  if (!s) continue;
  // レベルに「_」が付いた難易度は、譜面ページがまだ無い
  const d = DIFFS.filter(([L, k]) => song.charts?.[L] && s.levels?.[k] && s.levels[k] !== "0" && !String(s.levels[k]).includes("_"))
    .map(([, , c]) => c).join("");
  if (d) out[song.id] = `${s.id} ${d}`;
}

const prev = fs.existsSync(OUT) ? Object.keys(JSON.parse(fs.readFileSync(OUT, "utf8"))).length : 0;
const n = Object.keys(out).length;
console.log(`譜面保管所 ${byId.size} 曲 / 対応 ${n} 曲（全 ${songs.length} 曲、前回 ${prev} 曲）`);
if (n < Math.max(1000, prev * 0.95)) {
  console.log("::warning::対応する曲が少なすぎるので、前回の対応表を残します。譜面保管所のデータの形が変わった可能性があります");
  process.exit(0);
}
fs.writeFileSync(OUT, "{\n" + Object.keys(out).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(out[k])}`).join(",\n") + "\n}\n");
