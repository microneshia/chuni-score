import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDocsFromServer, setDoc, updateDoc, runTransaction, collection,
  serverTimestamp, deleteField, FieldPath, query, orderBy, limit, startAfter,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { FIREBASE_CONFIG, jacketUrl, DEFAULT_TARGET, SDVX_TOP } from "./config.js";
import { loadSongs } from "./songs.js";
import { bookmarkletCode, copyText, PLAYLOG_URL } from "./bookmarklet.js";
import { CLEAR_ORDER, COMBO_ORDER, CHAIN_ORDER, COMBO_NAME, CHAIN_NAME, mergeLabels, cleanLabels, sameLabels, hasLabels, labelChips } from "./labels.js";
import {
  DIFFS, rate100, rank, levelLabel, genreShort, fmt, computeFrames, needForTarget, rateTier, RANK_CLASS,
  justiceLoss, ATTACK_J,
} from "./rating.js";
import { RANK_STEPS, COMBO_FILTERS, emptyFilter, filterRows, filterChoices, toggle } from "./filter.js";
import { GOAL_RANKS, DEFAULT_GOAL, validGoal, goalLabel, suggest, gainText } from "./suggest.js";
import { renderFrameImage } from "./frameimage.js";

// ---------------------------------------------------------------- 状態
const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);

const S = {
  user: null,          // Firebase user
  songs: null,         // loadSongs() の結果
  users: new Map(),    // uid -> {name, scores, settings}
  viewUid: null,       // 表示中のユーザー
  tab: "frame",
  pending: null,       // 取込プレビュー
  ui: {                // 各画面の入力状態
    list: { ...emptyFilter(), sort: "rate", dir: -1, shown: 0, open: matchMedia("(min-width: 561px)").matches },
    sug: { frame: "best", goal: DEFAULT_GOAL, min: "", max: "", diff: "",
      near: { sort: "left", dir: 1, shown: 0 }, fresh: { sort: "gain", dir: -1, shown: 0 } },
    cmp: { uid: "", diff: "", filter: "all", sort: "abs", dir: -1 },
  },
};

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const num = (n) => (n == null ? "-" : Number(n).toLocaleString("ja-JP"));
const me = () => S.users.get(S.user?.uid);
const viewing = () => S.users.get(S.viewUid);
const isMine = () => S.viewUid === S.user?.uid;

function toast(msg, ms = 3000) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove("show"), ms);
}

// ---------------------------------------------------------------- 起動
const hashReady = captureHashImport();

// 一覧表の見出し行をヘッダーの直下に固定するため、ヘッダーの高さを CSS 変数に入れる
const hdr = document.querySelector("header");
new ResizeObserver(() => document.documentElement.style.setProperty("--hdr-h", hdr.offsetHeight + "px")).observe(hdr);

$("#login").addEventListener("click", async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { toast("ログイン失敗: " + e.message, 6000); }
});
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]");
  if (b) go(b.dataset.tab);
});
// 画面の中の「メニューへ戻る」や、メニューの各項目
$("#main").addEventListener("click", (e) => {
  const b = e.target.closest("[data-go]");
  if (b) go(b.dataset.go);
});
function go(tab) { S.tab = tab; render(); scrollTo(0, 0); }
$("#viewSel").addEventListener("change", (e) => { S.viewUid = e.target.value; render(); });

// パネルの外（暗い部分）を押しても閉じる。× と同じく、編集中の内容は保存しない。
// パネルの中で押して外で離したとき（文字を選んでいたときなど）は閉じない
{
  const dlg = $("#dlg");
  const outside = (e) => {
    const r = dlg.getBoundingClientRect();
    return e.target === dlg && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
  };
  let downOutside = false;
  dlg.addEventListener("pointerdown", (e) => { downOutside = outside(e); });
  dlg.addEventListener("click", (e) => {
    if (downOutside && outside(e)) dlg.close();
    downOutside = false;
  });
}

onAuthStateChanged(auth, async (user) => {
  S.user = user;
  document.body.classList.toggle("signed-in", !!user);
  document.body.classList.remove("ready");   // 読み込みが終わるまで（失敗したときも）タブは出さない
  if (!user) { $("#main").innerHTML = ""; return; }
  $("#main").innerHTML = `<p class="muted center">読み込み中…</p>`;
  try {
    [S.songs] = await Promise.all([S.songs ?? loadSongs(), loadAllUsers()]);
    if (!S.users.has(user.uid)) {
      // 一覧に自分が無いときは、自分のドキュメントだけをもう一度サーバーで確認する。
      // 初期データは、書き込む瞬間にもドキュメントが無いと確かめられたときだけ作る
      const init = { name: user.displayName ?? "名無し", scores: {}, settings: { target: DEFAULT_TARGET } };
      const found = await runTransaction(db, async (tx) => {
        const mine = await tx.get(doc(db, "users", user.uid));
        if (mine.exists()) return mine.data();
        tx.set(doc(db, "users", user.uid), { ...init, updatedAt: serverTimestamp() });
        return null;
      });
      if (found) {
        const v = found;
        S.users.set(user.uid, { name: v.name ?? "?", scores: v.scores ?? {}, labels: v.labels ?? {}, held: v.pending ?? {}, settings: v.settings ?? {} });
      } else {
        S.users.set(user.uid, { ...init, labels: {}, held: {} });
        toast(`${user.email} は初めてのログインなので、新しくデータを作りました。いつもと違うアカウントの場合は、設定からログアウトしてください`, 9000);
      }
    }
    S.viewUid = user.uid;
    flushHistory();
    const auto = await autoApplyHeld();
    if (auto) toast(`保留中だったスコア ${auto} 件を、楽曲データに追加されたので反映しました`, 5000);
    await hashReady;
    const p = sessionStorage.getItem("pendingImport");
    if (p) {
      sessionStorage.removeItem("pendingImport");
      S.pending = buildPreview(JSON.parse(p));
      S.tab = "import";
    }
    document.body.classList.add("ready");
    render();
  } catch (e) {
    console.error(e);
    $("#main").innerHTML = e.code === "permission-denied"
      ? `<div class="card"><p>${esc(user.email)} は許可されていません。</p>
         <p class="muted">Firestore ルールの許可リストへの追加が必要です。</p>
         <button class="btn" id="lo">ログアウト</button></div>`
      : e.code === "unavailable"
        ? `<div class="card"><p>サーバーに接続できませんでした。データは変更していません。</p>
           <p class="muted small">通信状態を確認して、ページを開き直してください。広告ブロックやブラウザの保護機能が、Google のサーバーとの通信を止めていることがあります。</p></div>`
        : `<div class="card"><p>読み込みに失敗しました: ${esc(e.message)}</p></div>`;
    $("#lo")?.addEventListener("click", () => signOut(auth));
  }
});

async function loadAllUsers() {
  // 必ずサーバーから読む。通信できないときに、空のキャッシュを「データ0件」と取り違えないため（取り違えるとエラーにする）
  const snap = await getDocsFromServer(collection(db, "users"));
  S.users.clear();
  snap.forEach((d) => {
    const v = d.data();
    S.users.set(d.id, { name: v.name ?? "?", scores: v.scores ?? {}, labels: v.labels ?? {}, held: v.pending ?? {}, settings: v.settings ?? {} });
  });
}

// ---------------------------------------------------------------- 保留中のスコア
// 楽曲データに見つからなかったスコアは Firestore の pending に「難易度|曲名」で保存しておき、
// 楽曲データに曲が追加されたら確認して反映する
const heldKey = (title, diff) => `${diff}|${title}`;
// 保留の候補曲。手がかり（ジャケットIDか公式の曲番号）があればそれで特定し、無ければ曲名で探す
const heldCands = (h) => {
  if (!S.songs) return [];
  const exact = h.ref ? S.songs.findRef(h.ref, h.diff) : null;
  return exact ? [exact] : S.songs.find(h.title, h.diff);
};
// 同名曲が複数あって自動では決められない保留の件数
const heldNeedPick = (u) => Object.values(u?.held ?? {}).filter((h) => heldCands(h).length > 1).length;

// 楽曲データで曲がひとつに決まる保留を自動で反映する。反映した件数を返す
async function autoApplyHeld() {
  const { n, error } = await applyAllHeld();
  if (error) console.error(error);
  return n;
}

// 曲がひとつに決まる保留をすべて反映する。途中で失敗したら、そこまでの分を履歴に残して error を返す
async function applyAllHeld() {
  let n = 0, before = null, error = null;
  const items = [];
  for (const [hk, h] of Object.entries(me()?.held ?? {})) {
    const c = heldCands(h);
    if (c.length !== 1) continue;           // 同名曲があるものは個別に選んでもらう
    try {
      const r = await applyHeld(hk, `${c[0].id}|${h.diff}`);
      before ??= r.before;
      items.push(...r.items);
      n++;
    } catch (e) { error = e; break; }
  }
  recordHistory("held", items, before);
  return { n, error };
}

// ---------------------------------------------------------------- データ変換
function rowsOf(user) {
  const rows = [], orphans = [];
  for (const [key, score] of Object.entries(user?.scores ?? {})) {
    const [id, diff] = key.split("|");
    const song = S.songs.byId.get(id);
    const ch = song?.c[diff];
    if (!ch) { orphans.push({ key, score }); continue; }
    rows.push({ key, song, diff, constVal: ch.constVal, unknown: ch.unknown, score, isNew: song.isNew, labels: user.labels?.[key] });
  }
  return { rows, orphans };
}

const framesOf = (user) => computeFrames(rowsOf(user).rows);

// ---------------------------------------------------------------- 描画
function render() {
  const sel = $("#viewSel");
  sel.innerHTML = [...S.users].map(([uid, u]) =>
    `<option value="${uid}" ${uid === S.viewUid ? "selected" : ""}>${esc(u.name)}</option>`).join("");
  const top = MENU_TABS.has(S.tab) ? "menu" : S.tab;   // メニューの中の画面では「メニュー」を選択中にする
  document.querySelectorAll("#tabs [data-tab]").forEach((b) => {
    b.classList.toggle("active", b.dataset.tab === top);
    if (b.dataset.tab === top) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  document.body.classList.toggle("readonly", !isMine());

  const f = framesOf(viewing());
  $("#rating").innerHTML = f.total ? rateHtml(f.total) : "-";

  const V = { frame: viewFrame, list: viewList, sug: viewSuggest, cmp: viewCompare, menu: viewMenu, history: viewHistory, import: viewImport, settings: viewSettings };
  V[S.tab]();
}

// ---- メニュー。画面を増やすときは、タブではなくここに足す
const MENU_TABS = new Set(["menu", "history", "import", "settings"]);
const backBar = (title) => `<div class="back-bar"><button type="button" class="back" data-go="menu" aria-label="メニューに戻る">‹</button><h2>${title}</h2></div>`;
const MENU_ICONS = {
  history: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>`,
  import: `<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4 20h16"/>`,
  settings: `<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
  guide: `<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 16.5h.01"/>`,
  theme: `<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>`,
};
function viewMenu() {
  const mine = isMine(), held = mine ? Object.keys(me().held ?? {}).length : 0;
  const dark = document.documentElement.dataset.theme === "dark";
  const row = (icon, label, note, attr, tag = "button") => `<${tag} ${tag === "button" ? `type="button" ` : ""}class="menu-row" ${attr}>
    <svg viewBox="0 0 24 24" aria-hidden="true">${MENU_ICONS[icon]}</svg><span>${label}</span><small>${note}</small></${tag}>`;
  const group = (title, rows) => `<h3 class="menu-h">${title}</h3><div class="card menu">${rows.join("")}</div>`;
  $("#main").innerHTML = group("記録を見る", [row("history", "更新履歴", mine ? "いつ何点伸びたか" : `${esc(viewing().name)} の記録`, `data-go="history"`)])
    + (mine ? group("データ", [row("import", "取込・バックアップ", held ? `保留中 ${held} 件` : "", `data-go="import"`)]) : "")
    + group("そのほか", [
      ...(mine ? [row("settings", "設定", "名前・目標レート", `data-go="settings"`)] : []),
      row("guide", "使い方", "", `href="guide.html"`, "a"),
      row("theme", "テーマ", dark ? "ダーク" : "ライト", `id="menuTheme"`),
    ]);
  $("#menuTheme").addEventListener("click", () => { $("#themeBtn").click(); viewMenu(); $("#menuTheme").focus(); });
}

function jacket(song, cls = "jk") {
  const u = jacketUrl(song?.jacket);
  return `<img class="${cls}" loading="lazy" src="${esc(u)}" alt="" onerror="this.onerror=null;this.classList.add('noimg');this.removeAttribute('src')">`;
}
// レートの数字。CHUNITHM のレート色で塗り、後ろに濃いフチの層を重ねる（v100 は 0.01 単位）
const rateHtml = (v100) => {
  const t = fmt(v100);
  return `<span class="rv" data-v="${t}"><span class="rf rc-${rateTier(v100)}">${t}</span></span>`;
};
// ランクの札。CHUNITHM-NET のアイコンの配色に寄せ、S・SS・SSS は文字色で見分けられるようにする
const rankBadge = (score) => { const r = rank(score); return `<span class="rk rk-${RANK_CLASS[r]}">${r}</span>`; };
// 取り込むデータの検証。リンクやファイルから来るので、形がおかしいものは捨てる
const MAX_RECORDS = 10000;
const validScore = (v) => Number.isInteger(v) && v >= 0 && v <= 1010000;
const validTitle = (t) => typeof t === "string" && t.trim().length > 0 && t.length <= 200;
const validKey = (k) => typeof k === "string" && /^[0-9a-f]{16}\|(BAS|ADV|EXP|MAS|ULT)$/.test(k);
const validRef = (r) => r && typeof r === "object" &&
  ((typeof r.j === "string" && /^[0-9a-f]{16}$/i.test(r.j)) || (r.i != null && /^\d{1,6}$/.test(String(r.i))));
const diffBadge = (d) => `<span class="dB d-${esc(d)}">${esc(d)}</span>`;
const constTxt = (r) => `${r.constVal.toFixed(1)}${r.unknown ? "<small>?</small>" : ""}`;

function card(r, i) {
  return `<div class="scard d-${r.diff}-b" data-key="${esc(r.key)}">
    <div class="jwrap">${jacket(r.song)}
      <span class="no">#${i + 1}</span>${diffBadge(r.diff)}
      <span class="lbs">${labelChips(r.labels)}</span>
      <span class="rt">${rateHtml(r.r100)}</span></div>
    <div class="meta"><b>${num(r.score)}</b> ${rankBadge(r.score)}
      <span class="cst">${constTxt(r)}</span></div>
    <div class="ttl">${esc(r.song.title)}</div></div>`;
}

// ---- ベスト枠／新曲枠（Excel「画像付き」相当）
function viewFrame() {
  const u = viewing();
  const f = framesOf(u);
  const target = u.settings?.target ?? DEFAULT_TARGET;
  const need = needForTarget(target, f);
  const pick = isMine() ? heldNeedPick(u) : 0;
  $("#main").innerHTML = `
    ${pick ? `<div class="card hl row-wrap"><span>保留中のスコアのうち ${pick} 件は、同じ名前の曲があるため、どの曲か選んでから反映してください。</span>
      <button class="btn" id="goHeld">確認する</button></div>` : ""}
    <div class="card sum">
      <div><span class="muted">レート</span><b class="big">${rateHtml(f.total)}</b></div>
      <div><span class="muted">ベスト枠平均</span><b>${rateHtml(f.bestAvg)}</b></div>
      <div><span class="muted">新曲枠平均</span><b>${rateHtml(f.newAvg)}</b></div>
      <div><span class="muted">ベスト枠ボーダー</span><b>${rateHtml(f.bestBorder)}</b></div>
      <div><span class="muted">新曲枠ボーダー</span><b>${rateHtml(f.newBorder)}</b></div>
      <div class="wide muted">${target.toFixed(2)} に必要：ベスト枠平均 <b>${rateHtml(need.best)}</b>
        ／ 新曲枠平均 <b>${rateHtml(need.neu)}</b></div>
    </div>
    ${f.best.length + f.neu.length ? `<div class="frame-tools"><button type="button" class="btn" id="frameImg">画像で保存</button></div>` : ""}
    <h2>ベスト枠 <small>(${f.best.length}/30)</small></h2>
    <div class="grid">${f.best.map(card).join("") || `<p class="muted">データがありません</p>`}</div>
    <h2>新曲枠 <small>(${f.neu.length}/20)</small></h2>
    <div class="grid">${f.neu.map(card).join("") || `<p class="muted">データがありません</p>`}</div>`;
  bindDetail($("#main"));
  $("#goHeld")?.addEventListener("click", () => { S.tab = "import"; render(); });
  $("#frameImg")?.addEventListener("click", openFrameImage);
}

// ---- 枠の画像化。作った画像を確かめてから、共有（スマホ）かダウンロードで保存する
async function openFrameImage() {
  const u = viewing();
  const dlg = $("#dlg");
  dlg.innerHTML = `<div class="fi">
    <div class="dt-head"><h3 class="fi-title" tabindex="-1" autofocus>枠の画像</h3>
      <button type="button" class="icon-btn dt-x" id="fx" aria-label="閉じる">×</button></div>
    <div class="fi-view" id="fiView"><p class="muted">画像を作成中…</p></div>
    <p class="small muted" id="fiNote"></p>
    <div class="row-wrap dt-actions" id="fiAct"><button type="button" class="btn" id="fiClose">閉じる</button></div></div>`;
  let url = null;
  dlg.onclose = () => { if (url) URL.revokeObjectURL(url); url = null; };
  $("#fx", dlg).onclick = $("#fiClose", dlg).onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();

  let res;
  try { res = await renderFrameImage({ name: u.name, frames: framesOf(u) }); }
  catch (e) {
    console.error(e);
    if ($("#fiView", dlg)) $("#fiView", dlg).innerHTML = `<p class="warn">画像を作れませんでした: ${esc(e.message)}</p>`;
    return;
  }
  const view = $("#fiView", dlg);
  if (!dlg.open || !view) return;   // 作っている間に閉じられた、または別の画面に替わった

  url = URL.createObjectURL(res.blob);
  const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
  const fname = `chuni-score-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.jpg`;
  const file = new File([res.blob], fname, { type: "image/jpeg" });
  const touch = matchMedia("(pointer: coarse)").matches;
  const canShare = touch && !!navigator.canShare?.({ files: [file] });

  view.innerHTML = `<img src="${url}" alt="${esc(u.name)} の枠の画像">`;
  $("#fiNote", dlg).textContent = [
    touch ? "画像を長押しして保存することもできます。" : "",
    res.missing ? `ジャケット画像を読み込めなかった曲が ${res.missing} 曲あります。少し待ってから作り直すと入ることがあります。` : "",
  ].filter(Boolean).join(" ");
  $("#fiAct", dlg).insertAdjacentHTML("afterbegin",
    (canShare ? `<button type="button" class="btn primary" id="fiShare">共有・保存</button>` : "") +
    `<a class="btn${canShare ? "" : " primary"}" href="${url}" download="${fname}">ダウンロード</a>`);
  $("#fiShare", dlg)?.addEventListener("click", async () => {
    try { await navigator.share({ files: [file] }); }
    catch (e) { if (e.name !== "AbortError") toast("共有できませんでした: " + e.message, 5000); }
  });
}

// ---- 表の見出し（押すと並び替え。同じ見出しをもう一度押すと昇順・降順が入れ替わる）
const ASC_FIRST = new Set(["title", "left"]);   // 最初に押したとき昇順にする項目
const sortTh = (st, key, label) => {
  const on = st.sort === key;
  return `<th aria-sort="${on ? (st.dir > 0 ? "ascending" : "descending") : "none"}"><button type="button" class="th-sort${on ? " on" : ""}" ` +
    `data-sort="${key}" title="${label}"><span class="lbl">${label}</span><span class="ar">${on ? (st.dir > 0 ? "↑" : "↓") : ""}</span></button></th>`;
};
function bindSortHead(root, st, redraw) {
  root.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
    const k = b.dataset.sort;
    if (st.sort === k) st.dir = -st.dir;
    else { st.sort = k; st.dir = ASC_FIRST.has(k) ? 1 : -1; }
    redraw();
  }));
}
const collator = new Intl.Collator("ja");
// 並び替え。値が無いもの（未登録など）は向きに関係なく最後に回す
function sortRows(rows, st, val, tie) {
  const f = val[st.sort];
  rows.sort((x, y) => {
    const a = f(x), b = f(y);
    if (a == null && b == null) return tie(x, y);
    if (a == null) return 1;
    if (b == null) return -1;
    const d = typeof a === "string" ? collator.compare(a, b) : a - b;
    return d * st.dir || tie(x, y);
  });
}

// ---- 曲（未登録も含む全譜面）。入力のたびに作り直すのは結果の部分だけにして、日本語の変換中に入力欄が消えないようにする
const LIST_PAGE = 200;
const LIST_SORTS = [["rate", "レート順"], ["score", "スコア順"], ["const", "定数順"], ["release", "配信日順"], ["title", "曲名順"]];
// 「登録済み」だけは表示の切り替えとして扱い、この端末に覚えておく。「条件を消す」でも変えない
const PLAYED_KEY = "chuni-list-played";
function loadPlayed() { try { return localStorage.getItem(PLAYED_KEY) === "1"; } catch (e) { return false; } }
function setPlayed(on) {
  S.ui.list.played = on;
  try { if (on) localStorage.setItem(PLAYED_KEY, "1"); else localStorage.removeItem(PLAYED_KEY); } catch (e) { /* 覚えられなくても絞り込みはできる */ }
}
function viewList() {
  const st = S.ui.list;
  st.played ??= loadPlayed();
  const { rows, orphans } = rowsOf(viewing());
  const f = computeFrames(rows);
  const inBest = new Set(f.best.map((r) => r.key)), inNew = new Set(f.neu.map((r) => r.key));
  const mine = new Map(f.all.map((r) => [r.key, r]));
  const all = S.songs.charts.map((ch) => {
    const key = `${ch.song.id}|${ch.diff}`;
    return mine.get(key) ?? { ...ch, key, isNew: ch.song.isNew, score: null, r100: null };
  });
  const { genres, vers } = filterChoices(S.songs.byId.values());
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${cur === v ? "selected" : ""}>${esc(l)}</option>`).join("");
  const chips = (name, list) => list.map(([v, l]) => `<button type="button" class="chip" data-chip="${name}" data-v="${esc(v)}">${esc(l)}</button>`).join("");

  $("#main").innerHTML = `
    <div class="card flt">
      <div class="flt-top">
        <input id="lq" type="search" placeholder="曲名・読み・アーティスト" aria-label="曲名・読み・アーティストで検索" value="${esc(st.q)}">
        <select id="ls" aria-label="並び順">${opts(LIST_SORTS, st.sort)}</select>
        <button type="button" class="btn" id="lfb" aria-controls="lf">絞り込み<span class="flt-n" id="lfn"></span></button>
        <button type="button" class="chip" id="lplayed">登録済み</button>
        <button type="button" class="btn mine-only" id="add">手動で登録</button>
      </div>
      <div class="chips" role="group" aria-label="難易度">${chips("diffs", DIFFS.map((d) => [d, d]))}</div>
      <div class="flt-more" id="lf">
        <div class="flt-row"><span>記録</span><div class="chips" role="group" aria-label="記録">${chips("ranks", RANK_STEPS)}</div></div>
        <div class="flt-row"><span>定数</span><div class="row-wrap">
          <input id="lmin" type="number" inputmode="decimal" step="0.1" min="1" max="16" aria-label="定数の下限" value="${esc(st.min)}"> 〜
          <input id="lmax" type="number" inputmode="decimal" step="0.1" min="1" max="16" aria-label="定数の上限" value="${esc(st.max)}"></div></div>
        <label class="flt-row"><span>コンボ</span><select id="lcombo">${opts(COMBO_FILTERS, st.combo)}</select></label>
        <label class="flt-row"><span>ジャンル</span><select id="lgenre">${opts([["", "すべて"], ...genres.map((g) => [g, g])], st.genre)}</select></label>
        <label class="flt-row"><span>バージョン</span><select id="lver">${opts([["", "すべて"], ["new", "新曲枠の対象"], ...vers], st.ver)}</select></label>
      </div>
    </div>
    <div class="flt-cnt"><p class="muted" id="lcnt" role="status"></p><button type="button" class="btn small-btn" id="lclear">条件を消す</button></div>
    <div id="lres"></div>
    ${orphans.length ? `<details class="card"><summary>楽曲マスタに見つからないスコア ${orphans.length} 件</summary>
      <p class="muted small">削除曲、またはIDが変わった可能性があります。</p>
      <ul>${orphans.map((o) => `<li>${esc(o.key)} : ${num(o.score)}</li>`).join("")}</ul></details>` : ""}`;

  const row = (r) => `<tr data-key="${esc(r.key)}">
    <td>${jacket(r.song, "th")}</td>
    <td>${diffBadge(r.diff)} ${esc(r.song.title)}
      ${inBest.has(r.key) ? `<span class="tag">BEST</span>` : ""}${inNew.has(r.key) ? `<span class="tag new">NEW枠</span>` : ""}
      ${hasLabels(r.labels) ? `<div class="lbs-row">${labelChips(r.labels)}</div>` : ""}
      <div class="muted small">${esc(genreShort(r.song.genre))} / Lv.${levelLabel(r.constVal)}</div></td>
    <td>${constTxt(r)}</td>
    ${r.score != null ? `<td>${num(r.score)}<div>${rankBadge(r.score)}</div></td><td>${rateHtml(r.r100)}</td>`
      : `<td class="muted">未登録</td><td></td>`}</tr>`;

  const res = $("#lres");
  // 条件や並び順を変えたら先頭のページに戻す。保存のあとなどの描き直しでは、出していた件数を保つ
  const draw = (keep = false) => {
    const list = filterRows(all, st);
    sortRows(list, st, { rate: (r) => r.r100, score: (r) => r.score, const: (r) => r.constVal, release: (r) => r.song.release || null, title: (r) => r.song.title },
      (a, b) => (b.r100 ?? -1) - (a.r100 ?? -1) || (b.score ?? -1) - (a.score ?? -1) || b.constVal - a.constVal);
    st.shown = Math.max(LIST_PAGE, keep ? st.shown : 0);

    document.querySelectorAll("#main [data-chip]").forEach((b) => b.setAttribute("aria-pressed", st[b.dataset.chip].includes(b.dataset.v)));
    $("#lplayed").setAttribute("aria-pressed", st.played);
    $("#ls").value = st.sort;
    const n = [st.ranks.length, st.min !== "" || st.max !== "", st.combo, st.genre, st.ver].filter(Boolean).length;
    $("#lfn").textContent = n || "";
    $("#lf").hidden = !st.open;
    $("#lfb").setAttribute("aria-expanded", st.open);
    $("#lclear").hidden = !n && !st.diffs.length && !st.q.trim();
    $("#lcnt").textContent = `${num(list.length)} 譜面（登録済み ${num(list.filter((r) => r.score != null).length)}）`;

    res.innerHTML = list.length ? `<table class="tbl"><thead><tr><th></th>${sortTh(st, "title", "曲名")}${sortTh(st, "const", "定数")}${sortTh(st, "score", "スコア")}${sortTh(st, "rate", "レート")}</tr></thead>
      <tbody>${list.slice(0, st.shown).map(row).join("")}</tbody></table><p class="center"><button type="button" class="btn" id="lmore">さらに表示</button></p>`
      : `<p class="muted center">条件に合う譜面はありません</p>`;
    bindSortHead(res, st, draw);
    const more = $("#lmore");
    if (!more) return;
    more.hidden = list.length <= st.shown;
    more.addEventListener("click", () => {
      $("tbody", res).insertAdjacentHTML("beforeend", list.slice(st.shown, st.shown + LIST_PAGE).map(row).join(""));
      st.shown += LIST_PAGE;
      more.hidden = list.length <= st.shown;
    });
  };
  draw(true);

  res.addEventListener("click", (e) => { const tr = e.target.closest("[data-key]"); if (tr) openDetail(tr.dataset.key); });
  let timer;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (res.isConnected) draw(); }, 250); };
  for (const [id, k] of [["#lq", "q"], ["#lmin", "min"], ["#lmax", "max"]]) $(id).addEventListener("input", (e) => { st[k] = e.target.value; later(); });
  for (const [id, k] of [["#lcombo", "combo"], ["#lgenre", "genre"], ["#lver", "ver"]]) $(id).addEventListener("change", (e) => { st[k] = e.target.value; draw(); });
  $("#ls").addEventListener("change", (e) => { st.sort = e.target.value; st.dir = ASC_FIRST.has(st.sort) ? 1 : -1; draw(); });
  document.querySelectorAll("#main [data-chip]").forEach((b) => b.addEventListener("click", () => {
    st[b.dataset.chip] = toggle(st[b.dataset.chip], b.dataset.v);
    if (st.ranks.includes("none")) setPlayed(false);   // 「登録済み」と「未登録」は同時には選べない
    draw();
  }));
  $("#lplayed").addEventListener("click", () => {
    setPlayed(!st.played);
    if (st.played) st.ranks = st.ranks.filter((v) => v !== "none");
    draw();
  });
  $("#lfb").addEventListener("click", () => { st.open = !st.open; $("#lf").hidden = !st.open; $("#lfb").setAttribute("aria-expanded", st.open); });
  $("#lclear").addEventListener("click", () => { Object.assign(st, emptyFilter(), { shown: 0 }); viewList(); });
  $("#add")?.addEventListener("click", () => openEdit(null));
}

function diffSelect(id, val, allLabel = "全難易度") {
  return `<select id="${id}"><option value="">${allLabel}</option>${DIFFS.map((d) =>
    `<option ${val === d ? "selected" : ""}>${d}</option>`).join("")}</select>`;
}

// ---- 提案。目標スコアを取ると合計レートが上がる譜面を、登録済みと未登録に分けて出す
const SUG_PAGE = 20;
const SUG_SORTS = {
  near: [["left", "残り点数順"], ["gain", "上がり幅順"], ["const", "定数順"], ["score", "スコア順"], ["title", "曲名順"]],
  fresh: [["gain", "上がり幅順"], ["const", "定数順"], ["title", "曲名順"]],
};
const SUG_VAL = { left: (r) => r.left, gain: (r) => r.gain, const: (r) => r.constVal, score: (r) => r.score, title: (r) => r.song.title };
function viewSuggest() {
  const st = S.ui.sug;
  const frames = framesOf(viewing());
  const opts = (list, cur) => list.map(([v, l]) => `<option value="${v}" ${String(cur) === String(v) ? "selected" : ""}>${l}</option>`).join("");

  // 入力のたびに作り直すのは結果の部分だけにして、入力欄からカーソルが外れないようにする
  $("#main").innerHTML = `
    <div class="card sg">
      <div class="sg-row"><span>対象枠</span><div class="chips" role="group" aria-label="対象枠">
        ${[["best", "ベスト枠"], ["new", "新曲枠"]].map(([v, l]) => `<button type="button" class="chip" data-frame="${v}">${l}</button>`).join("")}</div></div>
      <div class="sg-row"><span>目標</span><div class="row-wrap">
        <select id="sgr" aria-label="目標ランク">${opts(GOAL_RANKS.map(([r, s]) => [s, r]), st.goal)}<option value="">点数で指定</option></select>
        <input id="sgs" type="number" inputmode="numeric" min="1" max="1010000" step="1" aria-label="目標スコア" value="${st.goal}"> 点</div></div>
      <div class="sg-row"><span>定数</span><div class="row-wrap">
        <input id="smin" type="number" inputmode="decimal" step="0.1" min="1" max="16" aria-label="定数の下限" placeholder="なし" value="${esc(st.min)}"> 〜
        <input id="smax" type="number" inputmode="decimal" step="0.1" min="1" max="16" aria-label="定数の上限" placeholder="自動" value="${esc(st.max)}"></div></div>
      <label class="sg-row"><span>難易度</span>${diffSelect("sd", st.diff, "すべて")}</label>
    </div>
    <div id="sres"></div>`;

  const res = $("#sres"), rankSel = $("#sgr"), scoreIn = $("#sgs");
  const syncRank = () => { rankSel.value = GOAL_RANKS.some(([, s]) => s === st.goal) ? st.goal : ""; };

  const nameCell = (r) => `<td>${jacket(r.song, "th")}</td><td>${diffBadge(r.diff)} ${esc(r.song.title)}</td><td>${constTxt(r)}</td>`;
  const nearRow = (r) => `<tr data-key="${esc(r.key)}">${nameCell(r)}
    <td>${num(r.score)}<div>${rankBadge(r.score)}</div></td><td>${num(r.left)}</td><td>${gainText(r.gain)}</td></tr>`;
  const freshRow = (r) => `<tr data-key="${esc(r.key)}">${nameCell(r)}<td>${rateHtml(r.r100)}</td><td>${gainText(r.gain)}</td></tr>`;
  // 登録済み・未登録それぞれの、見出し・並び順・表。並び替えと「さらに表示」では、押したほうだけを描き直す
  const section = (k, title, rows, heads, row, none, note = "") => {
    const o = st[k], root = $(`#sg-${k}`);
    root.innerHTML = `<div class="sg-h"><h2>${title} <small>${num(rows.length)} 譜面</small></h2>
      <select aria-label="${title}の並び順">${opts(SUG_SORTS[k], o.sort)}</select></div>${note}<div class="sg-list"></div>`;
    const box = $(".sg-list", root), sortSel = $("select", root);
    const paint = (keep) => {
      sortSel.value = o.sort;
      sortRows(rows, o, SUG_VAL, (a, b) => (a.left ?? 0) - (b.left ?? 0) || b.gain - a.gain || b.constVal - a.constVal);
      o.shown = Math.max(SUG_PAGE, keep ? o.shown : 0);
      box.innerHTML = `${rows.length ? `<table class="tbl sgt"><thead><tr><th></th>${heads.map(([key, l]) => (key ? sortTh(o, key, l) : `<th>${l}</th>`)).join("")}</tr></thead>
          <tbody>${rows.slice(0, o.shown).map(row).join("")}</tbody></table>` : `<p class="muted">${none}</p>`}
        ${rows.length > o.shown ? `<p class="center"><button type="button" class="btn">さらに表示</button></p>` : ""}`;
      bindSortHead(box, o, () => paint(false));
      $(".center .btn", box)?.addEventListener("click", (e) => {
        $("tbody", box).insertAdjacentHTML("beforeend", rows.slice(o.shown, o.shown + SUG_PAGE).map(row).join(""));
        o.shown += SUG_PAGE;
        e.target.hidden = rows.length <= o.shown;
      });
    };
    sortSel.addEventListener("change", () => { o.sort = sortSel.value; o.dir = ASC_FIRST.has(o.sort) ? 1 : -1; paint(false); });
    return paint;
  };

  // 条件を変えたら先頭の件数に戻す。保存のあとなどの描き直しでは、出していた件数を保つ
  const draw = (keep = false) => {
    document.querySelectorAll("#main [data-frame]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.frame === st.frame));
    const isNew = st.frame === "new";
    const g = suggest({ charts: S.songs.charts, frames, goal: st.goal, isNew, diff: st.diff, min: st.min, max: st.max });
    const name = isNew ? "新曲枠" : "ベスト枠", goal = goalLabel(st.goal), room = g.size - g.count;
    $("#smax").placeholder = g.autoCap == null ? "なし" : g.autoCap.toFixed(1);

    const note = room > 0
      ? `${name}は ${g.count}/${g.size} 曲です。埋まるまでは、どの曲でも枠に入ります。`
      : `${name}の最低値は ${rateHtml(g.border)} です。${goal} を取るとこれを上回る曲と、枠の中でレートが上がる曲を出しています。`;
    const capNote = {
      done: `定数 ${g.cap?.toFixed(1)} まで（${goal} 以上を取れた譜面のうち、定数が3番目に高いもの）`,
      avg: `定数 ${g.cap?.toFixed(1)} まで（${goal} 以上の譜面が3つ未満なので、今の枠の平均から決めた目安）`,
      input: `定数 ${g.cap?.toFixed(1)} まで`,
      over: `定数の下限が自動の上限（${g.autoCap?.toFixed(1)}）より高いので、上限なしで出しています`,
      none: "記録が少なく、定数の上限を決められません。上の「定数」に入れると絞れます",
    }[g.capBy];
    const freshNone = g.minFresh != null && g.cap != null && g.minFresh > g.cap
      ? `${goal} でレートが上がる未登録の曲は、定数 ${g.minFresh.toFixed(1)} からです。見るには、上の「定数」の上限を上げてください。`
      : g.minFresh == null ? `${goal} でレートが上がる未登録の曲はありません。` : "条件に合う曲はありません。";

    res.innerHTML = `
      <p class="muted small">${note}<br>「上がり幅」は、その曲だけで ${goal} を取ったときに合計レートが上がる量です。</p>
      <section id="sg-near"></section><section id="sg-fresh"></section>`;
    section("near", "登録済みの曲", g.near, [["title", "曲名"], ["const", "定数"], ["score", "今"], ["left", "残り"], ["gain", "上がり幅"]],
      nearRow, "条件に合う曲はありません。")(keep);
    section("fresh", "未登録の曲", g.fresh, [["title", "曲名"], ["const", "定数"], ["", `${goal} で`], ["gain", "上がり幅"]],
      freshRow, freshNone, `<p class="muted small">${capNote}</p>`)(keep);
  };
  draw(true);

  res.addEventListener("click", (e) => { const tr = e.target.closest("[data-key]"); if (tr) openDetail(tr.dataset.key); });
  document.querySelectorAll("#main [data-frame]").forEach((b) => b.addEventListener("click", () => { st.frame = b.dataset.frame; draw(); }));
  let timer, fixed = st.goal;   // fixed: 打ち始める前の目標
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (res.isConnected) draw(); }, 250); };
  rankSel.addEventListener("change", () => {
    if (!rankSel.value) { scoreIn.focus(); scoreIn.select(); return; }
    st.goal = fixed = Number(rankSel.value);
    scoreIn.value = st.goal;
    draw();
  });
  // 打っている途中の点数でも計算はするが、打ち終わりが使えない値（空や 1,010,000 超え）なら、打ち始める前の目標に戻す
  scoreIn.addEventListener("input", () => {
    const n = Number(scoreIn.value);
    if (!validGoal(n)) return;
    st.goal = n;
    syncRank();
    later();
  });
  scoreIn.addEventListener("change", () => {
    const n = Number(scoreIn.value);
    if (validGoal(n)) { fixed = n; return; }
    toast("目標スコアは 1〜1,010,000 の整数で入れてください");
    scoreIn.value = st.goal = fixed;
    syncRank();
    clearTimeout(timer);
    draw();
  });
  for (const [id, k] of [["#smin", "min"], ["#smax", "max"]]) $(id).addEventListener("input", (e) => { st[k] = e.target.value; later(); });
  $("#sd").addEventListener("change", (e) => { st.diff = e.target.value; draw(); });
  syncRank();
}

// ---- スコア比較
function viewCompare() {
  const st = S.ui.cmp;
  const others = [...S.users].filter(([uid]) => uid !== S.viewUid);
  if (!others.length) {
    $("#main").innerHTML = `<div class="card"><p>比較できるユーザーがいません。</p>
      <p class="muted">他のユーザーがログインすると比較できます。Firestore ルールの許可リストへの追加が必要です。</p></div>`;
    return;
  }
  if (!others.some(([uid]) => uid === st.uid)) st.uid = others[0][0];
  const A = viewing(), B = S.users.get(st.uid);
  const fa = framesOf(A), fb = framesOf(B);
  const ra = new Map(fa.all.map((r) => [r.key, r])), rb = new Map(fb.all.map((r) => [r.key, r]));
  const keys = new Set([...ra.keys(), ...rb.keys()]);
  let rows = [...keys].map((k) => {
    const a = ra.get(k), b = rb.get(k), base = a ?? b;
    return { key: k, song: base.song, diff: base.diff, constVal: base.constVal, unknown: base.unknown, a: a?.score, b: b?.score,
      delta: (a?.score ?? 0) - (b?.score ?? 0) };
  });
  const both = rows.filter((r) => r.a != null && r.b != null);
  const win = both.filter((r) => r.delta > 0).length, lose = both.filter((r) => r.delta < 0).length;
  rows = rows.filter((r) => (!st.diff || r.diff === st.diff) && (
    st.filter === "all" ? true : st.filter === "both" ? r.a != null && r.b != null :
    st.filter === "win" ? r.a != null && r.b != null && r.delta > 0 :
    st.filter === "lose" ? r.a != null && r.b != null && r.delta < 0 :
    st.filter === "onlyA" ? r.b == null : r.a == null));
  sortRows(rows, st, {
    title: (r) => r.song.title, const: (r) => r.constVal, a: (r) => r.a, b: (r) => r.b,
    delta: (r) => (r.a != null && r.b != null ? r.delta : null),   // 差（勝ち負けの向きつき）
    abs: (r) => (r.a != null && r.b != null ? Math.abs(r.delta) : null),   // 差の大きさ。片方しか無い曲は最後
  }, (x, y) => y.constVal - x.constVal);

  $("#main").innerHTML = `
    <div class="card row-wrap">
      <span>${esc(A.name)} vs</span>
      <select id="cu">${others.map(([uid, u]) => `<option value="${uid}" ${uid === st.uid ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>
      ${diffSelect("cd", st.diff)}
      <select id="cf">${[["all", "すべて"], ["both", "両方プレイ"], ["win", "勝ち"], ["lose", "負け"], ["onlyA", `${A.name}のみ`], ["onlyB", "相手のみ"]]
        .map(([v, l]) => `<option value="${v}" ${st.filter === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>
      <select id="cs"><option value="abs" ${st.sort === "abs" ? "selected" : ""}>差が大きい順</option>
        <option value="const" ${st.sort === "const" ? "selected" : ""}>定数順</option>
        ${["abs", "const"].includes(st.sort) ? "" : `<option selected disabled>表の見出しで並び替え中</option>`}</select>
    </div>
    <div class="card sum">
      <div><span class="muted">${esc(A.name)}</span><b class="big">${rateHtml(fa.total)}</b></div>
      <div><span class="muted">${esc(B.name)}</span><b class="big">${rateHtml(fb.total)}</b></div>
      <div class="wide">共通 ${both.length} 譜面：<b class="win">${win} 勝</b> / <b class="lose">${lose} 敗</b> / ${both.length - win - lose} 分</div>
    </div>
    <table class="tbl cmp"><thead><tr><th></th>${sortTh(st, "title", "曲名")}${sortTh(st, "const", "定数")}${sortTh(st, "a", esc(A.name))}${sortTh(st, "b", esc(B.name))}${sortTh(st, "delta", "差")}</tr></thead><tbody>
    ${rows.slice(0, 500).map((r) => `<tr data-key="${esc(r.key)}">
      <td>${jacket(r.song, "th")}</td><td>${diffBadge(r.diff)} ${esc(r.song.title)}</td><td>${constTxt(r)}</td>
      <td>${num(r.a)}</td><td>${num(r.b)}</td>
      <td class="${r.a != null && r.b != null ? (r.delta > 0 ? "win" : r.delta < 0 ? "lose" : "") : "muted"}">
        ${r.a != null && r.b != null ? (r.delta > 0 ? "+" : "") + num(r.delta) : "-"}</td></tr>`).join("")}
    </tbody></table>${rows.length > 500 ? `<p class="muted">先頭500件を表示</p>` : ""}`;
  $("#cu").addEventListener("change", (e) => { st.uid = e.target.value; viewCompare(); });
  $("#cd").addEventListener("change", (e) => { st.diff = e.target.value; viewCompare(); });
  $("#cf").addEventListener("change", (e) => { st.filter = e.target.value; viewCompare(); });
  $("#cs").addEventListener("change", (e) => { st.sort = e.target.value; st.dir = -1; viewCompare(); });
  bindSortHead($("#main"), st, viewCompare);
  bindDetail($("#main"));
}

// ---- 取込

function viewImport() {
  if (!isMine()) { S.viewUid = S.user.uid; return render(); }
  const p = S.pending;
  $("#main").innerHTML = `${backBar("取込・バックアップ")}
    ${p ? previewHtml(p) : ""}
    ${heldHtml()}
    <div class="card">
      <h3>① ブックマークレット</h3>
      <div class="row-wrap">
        <button class="btn primary" id="bmc">ブックマークレットをコピー</button>
        <a class="btn" href="guide.html">登録方法・使い方</a>
      </div>
      <p class="small muted">登録済みなら → <a href="${PLAYLOG_URL}" target="_blank" rel="noopener">CHUNITHM-NET のプレイ履歴を開く ↗</a> で実行</p>
    </div>
    <div class="card">
      <h3>② テキストを貼り付け</h3>
      <p class="small muted">PC拡張機能の形式：曲名⇥難易度⇥スコア</p>
      <textarea id="tsv" rows="5" placeholder="曲名&#9;MAS&#9;1007500"></textarea>
      <button class="btn" id="tsvGo">プレビュー</button>
    </div>
    <div class="card">
      <h3>③ JSON ファイル</h3>
      <p class="small muted">Excel からの移行やバックアップの復元に使います。</p>
      <input type="file" id="file" accept=".json,application/json">
    </div>
    <div class="card">
      <h3>バックアップ</h3>
      <button class="btn" id="exp">スコアをJSONで保存</button>
    </div>`;

  $("#bmc").addEventListener("click", () => copy(bookmarkletCode()));
  $("#tsvGo").addEventListener("click", () => {
    const recs = $("#tsv").value.split(/\r?\n/).map((l) => l.split("\t")).filter((a) => a.length >= 3)
      .map(([t, d, s]) => [t.trim(), d.trim().toUpperCase(), Number(String(s).replace(/[,\s]/g, ""))]);
    S.pending = buildPreview({ src: "paste", r: recs });
    viewImport();
  });
  $("#file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      S.pending = buildPreviewFromKeyed(j.scores ?? j, j.labels ?? {});
      viewImport();
    } catch (err) { toast("JSONを読めませんでした: " + err.message, 5000); }
  });
  $("#exp").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), scores: me().scores, labels: me().labels }, null, 1)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `chunithm-scores-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
  });
  if (p) bindPreview();
  bindHeld();
}

function heldHtml() {
  const list = Object.entries(me().held ?? {});
  if (!list.length) return "";
  list.sort(([, a], [, b]) => (heldCands(b).length > 0) - (heldCands(a).length > 0) || (b.at ?? 0) - (a.at ?? 0));
  const ready = list.filter(([, h]) => heldCands(h).length).length;
  return `<div class="card" id="held">
    <h3>保留中のスコア <small class="muted">${list.length} 件</small></h3>
    <p class="small muted">取り込んだときに楽曲データに無かった曲です。楽曲データに追加されると、次にサイトを開いたときに自動で反映されます。同じ名前の曲があるものは、選んでから反映してください。</p>
    ${ready ? `<div class="row-wrap" style="margin:8px 0"><button class="btn primary" id="heldAll">反映できる ${ready} 件をすべて反映</button></div>` : ""}
    <table class="dtbl"><tbody>${list.map(([hk, h]) => {
      const c = heldCands(h);
      const cur = c.length === 1 ? me().scores[`${c[0].id}|${h.diff}`] : null;
      const state = !c.length ? `<span class="muted small">楽曲データ待ち</span>`
        : c.length === 1 ? `<span class="small win">反映できます</span>${cur != null ? `<span class="muted small">　登録済み ${num(cur)}</span>` : ""}`
        : `<select data-hpick="${esc(hk)}"><option value="">同名曲を選択…</option>${c.map((s) =>
            `<option value="${s.id}">${esc(s.artist)} / ${esc(s.genre)}</option>`).join("")}</select>`;
      return `<tr><td>${diffBadge(h.diff)} ${esc(h.title)}<div>${state}</div></td>
        <td class="n">${num(h.score)} ${rankBadge(h.score)}${hasLabels(h.labels) ? `<div class="lbs-row">${labelChips(h.labels)}</div>` : ""}</td>
        <td class="n"><div class="row-wrap" style="justify-content:flex-end">
          ${c.length ? `<button class="btn small-btn" data-happly="${esc(hk)}">反映</button>` : ""}
          <button class="btn small-btn danger" data-hdel="${esc(hk)}">削除</button></div></td></tr>`;
    }).join("")}</tbody></table></div>`;
}

function bindHeld() {
  const box = $("#held");
  if (!box) return;
  const target = (hk) => {
    const h = me().held[hk];
    const c = heldCands(h);
    if (c.length === 1) return `${c[0].id}|${h.diff}`;
    const picked = box.querySelector(`[data-hpick="${CSS.escape(hk)}"]`)?.value;
    return picked ? `${picked}|${h.diff}` : null;
  };
  const done = (msg) => { toast(msg); render(); };
  box.querySelectorAll("[data-happly]").forEach((b) => b.addEventListener("click", async () => {
    const hk = b.dataset.happly;
    const key = target(hk);
    if (!key) return toast("同名曲のどれかを選んでください");
    try { const r = await applyHeld(hk, key); recordHistory("held", r.items, r.before); done("反映しました"); } catch (e) { toast("失敗: " + e.message, 6000); }
  }));
  box.querySelectorAll("[data-hdel]").forEach((b) => b.addEventListener("click", async () => {
    const h = me().held[b.dataset.hdel];
    if (!confirm(`保留中の「${h.title}」${h.diff} ${num(h.score)} を削除しますか？`)) return;
    try { await deleteHeld(b.dataset.hdel); done("削除しました"); } catch (e) { toast("失敗: " + e.message, 6000); }
  }));
  $("#heldAll")?.addEventListener("click", async () => {
    const { n, error } = await applyAllHeld();
    if (error) { toast("失敗: " + error.message, 6000); render(); } else done(`${n} 件を反映しました`);
  });
}

async function copy(text) {
  toast((await copyText(text)) ? "コピーしました" : "コピーできませんでした。使い方ページのコード表示から手動でコピーしてください", 4000);
}

// ブックマークレット等の [曲名, 難易度, スコア] → プレビュー
function buildPreview(payload) {
  const cur = me().scores;
  const items = [];
  const best = new Map();
  for (const [title, diff, score, labels, ref] of (Array.isArray(payload.r) ? payload.r : []).slice(0, MAX_RECORDS)) {
    if (!DIFFS.includes(diff) || !validScore(score) || !validTitle(title)) continue;
    const k = title + "|" + diff;
    const cur = best.get(k);
    if (!cur) { best.set(k, [title.trim(), diff, score, cleanLabels(labels || {}), validRef(ref) ? ref : null]); continue; }
    if (score > cur[2]) cur[2] = score;
    cur[3] = mergeLabels(cur[3], cleanLabels(labels || {}));
    if (!cur[4] && validRef(ref)) cur[4] = ref;
  }
  for (const [title, diff, score, labels, ref] of best.values()) {
    // 手がかり（ジャケットID・公式の曲番号）で特定できればそれを使い、できなければ曲名で探す
    const exact = ref ? S.songs.findRef(ref, diff) : null;
    const cands = exact ? [exact] : S.songs.find(title, diff);
    const it = { title, diff, score, labels, ref, cands, pick: cands.length === 1 ? cands[0].id : "" };
    items.push(it);
  }
  for (const it of items) classify(it, cur);
  return { src: payload.src, at: payload.at, items };
}

// {"id|DIFF": score | {score}} 形式
function buildPreviewFromKeyed(obj, labelsObj = {}) {
  const cur = me().scores;
  const items = [];
  for (const [key, v] of Object.entries(obj && typeof obj === "object" ? obj : {}).slice(0, MAX_RECORDS)) {
    const score = typeof v === "number" ? v : v?.score;
    if (!validKey(key) || !validScore(score)) continue;   // 形のおかしい行は読まない
    const [id, diff] = key.split("|");
    const song = S.songs.byId.get(id);
    const it = { title: song?.title ?? v?.title ?? id, diff, score, labels: cleanLabels(labelsObj[key]), cands: song ? [song] : [], pick: song ? id : "" };
    if (!song) it.forceKey = key; // マスタに無くても保存はできるようにする
    items.push(it);
  }
  for (const it of items) classify(it, cur);
  return { src: "file", items };
}

function classify(it, cur) {
  const key = it.forceKey ?? (it.pick ? `${it.pick}|${it.diff}` : null);
  it.key = key;
  if (!key) { it.state = it.cands.length > 1 ? "ambiguous" : "unmatched"; return; }
  const old = cur[key];
  it.old = old;
  const oldL = cleanLabels(me().labels[key]);
  it.newLabels = mergeLabels(oldL, it.labels);
  it.labelUp = !sameLabels(oldL, it.newLabels);
  it.state = old == null ? "new" : it.score > old ? "up" : it.labelUp ? "label" : "same";
}

function previewHtml(p) {
  const by = (s) => p.items.filter((i) => i.state === s);
  const saveN = by("new").length + by("up").length + by("label").length + by("unmatched").length;
  const label = { new: "新規", up: "更新", label: "ラベルのみ更新", same: "既存スコア以下のため変化なし", ambiguous: "同名曲があるため選択が必要", unmatched: "楽曲データに見つからない" };
  const line = (i) => `<li>${diffBadge(i.diff)} ${esc(i.title)}：${i.state === "label" ? num(i.old) : `${i.old != null ? `${num(i.old)} → ` : ""}<b>${num(i.score)}</b>`}` +
    `${i.labelUp ? ` <span class="lbs-row inline">${labelChips(i.newLabels)}</span>` : ""}</li>`;
  return `<div class="card hl">
    <h3>取込プレビュー <small class="muted">${esc(p.src ?? "")} ${p.at ? esc(new Date(p.at).toLocaleString("ja-JP")) : ""}</small></h3>
    ${["up", "new", "label"].map((s) => by(s).length ? `<details ${s === "up" ? "open" : ""}><summary>${label[s]} ${by(s).length} 件</summary><ul class="small">${by(s).map(line).join("")}</ul></details>` : "").join("")}
    ${by("ambiguous").length ? `<details open><summary>${label.ambiguous} ${by("ambiguous").length} 件</summary><ul class="small">
      ${by("ambiguous").map((i) => `<li>${diffBadge(i.diff)} ${esc(i.title)} ${num(i.score)}
        <select data-amb="${esc(i.title + "|" + i.diff)}"><option value="">選択…</option>${i.cands.map((c) =>
          `<option value="${c.id}">${esc(c.artist)} / ${esc(c.genre)}</option>`).join("")}</select></li>`).join("")}</ul></details>` : ""}
    ${by("unmatched").length ? `<details><summary>${label.unmatched} ${by("unmatched").length} 件</summary>
      <p class="small muted">保留として保存します。楽曲データに追加されたら、取込画面で確認して反映できます。</p>
      <ul class="small">${by("unmatched").map(line).join("")}</ul></details>` : ""}
    ${by("same").length ? `<p class="muted small">${label.same} ${by("same").length} 件</p>` : ""}
    <div class="row-wrap"><button class="btn primary" id="pvSave" ${saveN ? "" : "disabled"}>${saveN} 件を保存</button>
    <button class="btn" id="pvCancel">破棄</button></div></div>`;
}

function bindPreview() {
  document.querySelectorAll("[data-amb]").forEach((sel) => sel.addEventListener("change", (e) => {
    const it = S.pending.items.find((i) => i.title + "|" + i.diff === e.target.dataset.amb);
    it.pick = e.target.value;
    classify(it, me().scores);
    viewImport();
  }));
  $("#pvCancel").addEventListener("click", () => { S.pending = null; viewImport(); });
  $("#pvSave").addEventListener("click", async () => {
    const upd = {}, lupd = {}, hupd = {};
    for (const i of S.pending.items) {
      if (i.state === "new" || i.state === "up") upd[i.key] = i.score;
      if (i.key && i.labelUp && i.state !== "ambiguous" && i.state !== "unmatched") lupd[i.key] = i.newLabels;
      if (i.state === "unmatched" && !i.forceKey) {
        // すでに保留中なら、スコアは高いほう、ラベルは良いほうを残す
        const hk = heldKey(i.title, i.diff), old = me().held[hk];
        hupd[hk] = { title: i.title, diff: i.diff, score: Math.max(i.score, old?.score ?? 0),
          labels: mergeLabels(old?.labels, i.labels), at: Date.now() };
        const ref = i.ref || old?.ref;
        if (ref) hupd[hk].ref = ref;
      }
    }
    try {
      try {
        const n = await saveScores(upd, lupd, hupd);
        toast(n ? `${n} 件を保存しました` : "保存済みのデータのほうが良いため、変化はありませんでした");
      } catch (e) {
        // Firestore ルールに labels や pending を足し忘れていると、まとめた書き込みごと拒否される。
        // その場合はスコアだけでも保存して、ルールの更新を案内する
        if (e.code !== "permission-denied" || (!Object.keys(lupd).length && !Object.keys(hupd).length)) throw e;
        await saveScores(upd);
        toast("スコアは保存しましたが、ラベルと保留は保存できませんでした。Firestore ルールに labels と pending が入っているか確認してください", 9000);
      }
      S.pending = null;
      S.tab = "frame";
      render();
    } catch (e) { toast("保存失敗: " + e.message, 6000); }
  });
}

// ---- 設定
function viewSettings() {
  if (!isMine()) { S.viewUid = S.user.uid; return render(); }
  const u = me();
  $("#main").innerHTML = `${backBar("設定")}
    <div class="card form">
      <label>表示名 <input id="nm" value="${esc(u.name)}" maxlength="20"></label>
      <label>目標レート <input id="tg" type="number" step="0.01" value="${(u.settings?.target ?? DEFAULT_TARGET).toFixed(2)}"></label>
      <button class="btn primary" id="sv">保存</button>
    </div>
    <div class="card"><p class="muted small">ログイン中：${esc(S.user.email)}</p>
      <button class="btn" id="lo">ログアウト</button></div>`;
  $("#sv").addEventListener("click", async () => {
    const name = $("#nm").value.trim() || "名無し";
    const target = Number($("#tg").value) || DEFAULT_TARGET;
    try {
      await setDoc(doc(db, "users", S.user.uid), { name, settings: { target }, updatedAt: serverTimestamp() }, { merge: true });
      u.name = name; u.settings = { ...u.settings, target };
      toast("保存しました"); render();
    } catch (e) { toast("保存失敗: " + e.message, 6000); }
  });
  $("#lo").addEventListener("click", () => signOut(auth));
}

// ---- 更新履歴。保存1回を1件として、新しい順に表示する（友人の履歴も見られる）
const HISTORY_PAGE = 20;
const HISTORY_SRC = { import: "取込", held: "保留の反映", edit: "手動" };
async function viewHistory() {
  const uid = S.viewUid;
  const box = $("#main");
  box.innerHTML = `${backBar("更新履歴")}<div id="hist"></div><p class="muted center" id="histMsg">読み込み中…</p>`;
  const list = $("#hist"), msg = $("#histMsg");
  const here = () => S.tab === "history" && S.viewUid === uid && list.isConnected;   // 読んでいる間に別の画面へ移ったら何もしない
  // まだサーバーに送れていない自分の分も混ぜる
  const local = isMine() ? loadQueue().map((q) => ({ id: q.id, ...q.entry })) : [];
  const all = new Map();
  let last = null, more = true;
  const draw = () => {
    const rows = [...all.values()].filter((h) => Number.isFinite(h.at) && Array.isArray(h.items)).sort((a, b) => b.at - a.at);
    list.innerHTML = rows.map((h) => historyCard(h)).join("");
    bindDetail(list);
    msg.innerHTML = more ? `<button type="button" class="btn" id="histMore">さらに表示</button>`
      : rows.length ? "" : "まだ記録がありません。次にスコアを保存したときから残ります。";
    $("#histMore")?.addEventListener("click", next);
  };
  async function next() {
    msg.textContent = "読み込み中…";
    try {
      const col = collection(db, "users", uid, "history");
      const snap = await getDocsFromServer(query(col, orderBy("at", "desc"), ...(last ? [startAfter(last)] : []), limit(HISTORY_PAGE)));
      if (!here()) return;
      snap.forEach((d) => { all.set(d.id, d.data()); last = d; });
      more = snap.size === HISTORY_PAGE;
      for (const h of local) if (!all.has(h.id)) all.set(h.id, h);
      draw();
    } catch (e) {
      if (!here()) return;
      console.error(e);
      for (const h of local) if (!all.has(h.id)) all.set(h.id, h);
      draw();
      msg.innerHTML = e.code === "permission-denied"
        ? "サーバーの履歴を読めませんでした。Firestore ルールに history の許可が必要です（SETUP.md の「更新履歴を使う」）。"
        : `サーバーの履歴を読めませんでした: ${esc(e.message)}<br><button type="button" class="btn" id="histMore">もう一度読み込む</button>`;
      $("#histMore")?.addEventListener("click", next);
    }
  }
  await next();
}

function historyCard(h) {
  const items = h.items.filter((x) => x && validKey(x.k) && validScore(x.s)).map((x) => {
    const [id, diff] = x.k.split("|");
    const song = S.songs.byId.get(id);
    return { ...x, o: validScore(x.o) ? x.o : null, diff, song, r: song?.c[diff] ? rate100(song.c[diff].constVal, x.s) : null };
  }).sort((a, b) => (b.r ?? 0) - (a.r ?? 0));
  const line = (x) => `<tr${x.song?.c[x.diff] ? ` data-key="${esc(x.k)}" class="is-link"` : ""}>
    <td>${diffBadge(x.diff)} ${esc(x.song?.title ?? "（楽曲データに無い曲）")}${hasLabels(cleanLabels(x.l)) ? `<div class="lbs-row">${labelChips(x.l)}</div>` : ""}</td>
    <td class="n">${num(x.s)} ${rankBadge(x.s)}<div class="small">${x.o == null ? `<span class="muted">初登録</span>`
      : x.s === x.o ? `<span class="muted">${h.src === "edit" ? "ランプ変更" : "ランプ更新"}</span>` : `<span class="${x.s > x.o ? "win" : "lose"}">${x.s > x.o ? "+" : ""}${num(x.s - x.o)}</span>`}</div></td>
    <td class="n">${x.r != null ? rateHtml(x.r) : ""}</td></tr>`;
  const table = (a) => `<table class="dtbl"><tbody>${a.map(line).join("")}</tbody></table>`;
  const [r0, r1] = Array.isArray(h.r) ? h.r : [];     // 保存前と保存後のレート
  const d = Number.isFinite(r0) && Number.isFinite(r1) ? r1 - r0 : 0;
  const SHOW = 8;
  return `<div class="card hist">
    <div class="hist-head"><b>${esc(new Date(h.at).toLocaleString("ja-JP", { year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }))}</b>
      <span class="muted small">${HISTORY_SRC[h.src] ?? ""} ${items.length} 件</span>
      ${Number.isFinite(r1) ? `<span class="hist-r">${rateHtml(r1)}${d ? ` <small class="${d > 0 ? "win" : "lose"}">${d > 0 ? "+" : ""}${fmt(d)}</small>` : ""}</span>` : ""}</div>
    ${table(items.slice(0, SHOW))}
    ${items.length > SHOW ? `<details><summary>残り ${items.length - SHOW} 件</summary>${table(items.slice(SHOW))}</details>` : ""}</div>`;
}

// ---------------------------------------------------------------- 楽曲の詳細
// 曲を押したときは、まず詳細（曲情報・表示中の人の記録・ほかの人のスコア・難易度ごとの記録）を出す。編集は「編集」から
function bindDetail(root) {
  root.querySelectorAll("[data-key]").forEach((el) => el.addEventListener("click", () => openDetail(el.dataset.key)));
}

// 難易度ごとの記録と、譜面保管所の譜面ページへのリンク（ページがある難易度だけ）
function diffsHtml(song, diff, scores) {
  const list = DIFFS.filter((d) => song.c[d]).map((d) => ({ d, c: song.c[d], url: S.songs.chartUrl(song.id, d), sc: scores?.[`${song.id}|${d}`] }));
  return `<h3>難易度ごとの記録</h3>
    <table class="dtbl dl"><tbody>${list.map(({ d, c, url, sc }) => `<tr data-k="${esc(`${song.id}|${d}`)}" class="${d === diff ? "is-cur" : "is-link"}">
      <td>${diffBadge(d)}</td><td class="n">${c.constVal.toFixed(1)}${c.unknown ? "<small>?</small>" : ""}</td>
      <td class="n">${sc != null ? `${num(sc)} ${rankBadge(sc)}` : `<span class="muted">未登録</span>`}</td>
      <td>${url ? `<a class="ch-link" href="${esc(url)}" target="_blank" rel="noopener" aria-label="${d} の譜面を譜面保管所で見る">譜面<span aria-hidden="true"> ↗</span></a>` : ""}</td></tr>`).join("")}</tbody></table>
    ${list.some((x) => x.url) ? "" : `<p class="muted small">譜面はまだ見つかっていません。<a href="${SDVX_TOP}" target="_blank" rel="noopener">譜面保管所で探す ↗</a></p>`}`;
}

// 各ランクまでに出せる JUSTICE・ATTACK の個数と、今のスコアから届くまでに減らす ATTACK の個数。ノーツ数が分からない譜面では出さない
const JUSTICE_GOALS = [1009000, 1007500, 1005000, 1000000];
function justiceHtml(notes, score) {
  if (!notes) return "";
  const cur = score != null ? justiceLoss(notes, score) : null;
  return `<h3>ランク別の許容数<span class="nw">（総ノーツ数 ${num(notes)}）</span></h3>
    <table class="dtbl jt"><thead><tr><th>ランク</th><th>JUSTICE</th><th>ATTACK</th>${cur != null ? "<th>減らす ATTACK</th>" : ""}</tr></thead><tbody>
    ${JUSTICE_GOALS.map((g) => {
      const j = justiceLoss(notes, g);
      return `<tr><td>${rankBadge(g)}</td><td class="n">${j >= notes ? "全部可" : `${num(j)} 個`}</td><td class="n">${num(Math.floor(j / ATTACK_J))} 個</td>
        ${cur == null ? "" : `<td class="n">${score >= g ? `<span class="win">達成</span>` : `${num(Math.ceil(Math.max(1, cur - j) / ATTACK_J))} 個`}</td>`}</tr>`;
    }).join("")}</tbody></table>`;
}

function openDetail(key) {
  const [id, diff] = key.split("|");
  const song = S.songs.byId.get(id);
  const ch = song?.c[diff];
  if (!ch) return;
  const dlg = $("#dlg");
  const v = viewing();
  const f = framesOf(v);
  const bi = f.best.findIndex((r) => r.key === key), ni = f.neu.findIndex((r) => r.key === key);
  const myScore = v.scores?.[key];
  const frameTxt = bi >= 0 ? `ベスト枠 #${bi + 1}` : ni >= 0 ? `新曲枠 #${ni + 1}` : "";
  const rateOf = (sc) => (sc != null ? rateHtml(rate100(ch.constVal, sc)) : "");
  // 表示中の人以外のスコア。高い順
  const people = [...S.users].filter(([uid]) => uid !== S.viewUid).map(([uid, u]) => ({ name: u.name, score: u.scores?.[key], labels: u.labels?.[key] }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const delta = (sc) => {
    if (sc == null || myScore == null) return "";
    const d = sc - myScore;
    return d ? `<span class="${d > 0 ? "win" : "lose"}">${d > 0 ? "+" : ""}${num(d)}</span>` : "±0";
  };
  // アーティスト名は長いものがあるので、途中で折り返す
  const nw = (t) => `<span class="nw">${esc(t)}</span>`;
  const info = [esc(song.artist), song.genre && nw(song.genre), song.bpm && nw(`BPM ${song.bpm}`), song.release && nw(`${song.release.replaceAll("-", "/")} 配信`)]
    .filter(Boolean).join(" / ");
  dlg.innerHTML = `<div class="dt">
    <button type="button" class="icon-btn dt-x" id="dx" aria-label="閉じる">×</button>
    <div class="dt-head">
      ${jacket(song, "dt-jk")}
      <div class="dt-meta">
        <p class="dt-title" tabindex="-1" autofocus>${esc(song.title)}</p>
        <p class="muted small">${info}</p>
        <p class="dt-chart">${diffBadge(diff)} <span>Lv.${levelLabel(ch.constVal)}</span><span class="muted">定数 ${constTxt({ constVal: ch.constVal, unknown: ch.unknown })}</span>
          ${song.isNew ? `<span class="tag new">新曲</span>` : ""}</p>
      </div>
    </div>
    <div class="dt-me">
      <div class="dt-mine">
        <p class="small"><span class="muted">${esc(v.name)}</span>${myScore != null ? ` <span class="nw">単曲レート ${rateOf(myScore)}</span>${frameTxt ? ` <span class="muted nw">${frameTxt}</span>` : ""}` : ""}</p>
        ${myScore != null ? `<div class="dt-score"><b>${num(myScore)}</b> ${rankBadge(myScore)} ${labelChips(v.labels?.[key])}</div>`
      : `<p class="muted">未登録</p>`}
      </div>
      ${isMine() ? `<button type="button" class="btn" id="dedit">${myScore != null ? "編集" : "スコアを登録"}</button>` : ""}
    </div>
    ${people.length ? `<h3>ほかの人のスコア</h3>
    <table class="dtbl ot"><tbody>${people.map((p) => `<tr>
      <td>${esc(p.name)}</td>
      <td>${p.score != null ? `<span class="n nw">${num(p.score)} ${rankBadge(p.score)}</span>` : `<span class="muted">未登録</span>`}
        ${hasLabels(p.labels) ? `<span class="lbs-row inline">${labelChips(p.labels)}</span>` : ""}</td>
      <td class="n">${rateOf(p.score)}</td>
      <td class="n small">${delta(p.score)}</td></tr>`).join("")}</tbody></table>` : ""}
    ${diffsHtml(song, diff, v.scores)}
    ${justiceHtml(ch.notes, myScore)}
    </div>`;
  dlg.onclose = null;
  $("#dx", dlg).onclick = () => dlg.close();
  $("#dedit", dlg)?.addEventListener("click", () => { dlg.close(); openEdit(key); });
  dlg.querySelectorAll("tr.is-link[data-k]").forEach((tr) => tr.addEventListener("click", (e) => {
    if (e.target.closest("a")) return;   // 譜面のリンクを押したときは、難易度を切り替えない
    dlg.close();
    openDetail(tr.dataset.k);
  }));
  if (!dlg.open) dlg.showModal();
}

// ---------------------------------------------------------------- 編集

function openEdit(key) {
  const dlg = $("#dlg");
  let sel = null; // {song, diff}
  if (key) {
    const [id, diff] = key.split("|");
    sel = { song: S.songs.byId.get(id), diff };
  }
  const cur = key ? me().scores[key] : null;
  const curL = key ? cleanLabels(me().labels[key]) : {};
  const opts = (list, val, name = (v) => v) => `<option value="">なし</option>` +
    list.map((v) => `<option value="${v}" ${v === val ? "selected" : ""}>${name(v)}</option>`).join("");
  const draw = () => {
    dlg.innerHTML = `<form method="dialog" class="form">
      ${sel ? `<div class="row-wrap">${jacket(sel.song, "th")}<b tabindex="-1" autofocus>${esc(sel.song.title)}</b></div>
        <label>難易度 <select id="ed">${Object.keys(sel.song.c).map((d) => `<option ${d === sel.diff ? "selected" : ""}>${d}</option>`).join("")}</select></label>`
      : `<input id="eq" type="search" placeholder="曲名・読み・アーティストで検索"><ul id="er" class="pick"></ul>`}
      <label>スコア <input id="es" type="number" inputmode="numeric" min="0" max="1010000" value="${cur ?? ""}"></label>
      <div class="row-wrap">
        <label>クリア <select id="ec">${opts(CLEAR_ORDER, curL.clear)}</select></label>
        <label>コンボ <select id="ef">${opts(COMBO_ORDER, curL.combo, (v) => COMBO_NAME[v])}</select></label>
        <label>フルチェイン <select id="ech">${opts(CHAIN_ORDER, curL.chain, (v) => CHAIN_NAME[v])}</select></label>
      </div>
      <p class="muted small" id="ei"></p>
      <div class="row-wrap">
        <button class="btn primary" id="eok" value="ok">保存</button>
        ${cur != null ? `<button class="btn danger" id="edel" value="del">削除</button>` : ""}
        <button class="btn" value="cancel">閉じる</button></div></form>`;
    const info = () => {
      const s = Number($("#es", dlg).value);
      const ch = sel?.song.c[$("#ed", dlg)?.value ?? sel?.diff];
      $("#ei", dlg).textContent = ch && s ? `定数 ${ch.constVal.toFixed(1)} → ${rank(s)} / 単曲レート ${fmt(rate100(ch.constVal, s))}` : "";
    };
    $("#es", dlg).addEventListener("input", info);
    $("#ed", dlg)?.addEventListener("change", info);
    info();
    $("#eq", dlg)?.addEventListener("input", (e) => {
      $("#er", dlg).innerHTML = S.songs.search(e.target.value).map((s) =>
        `<li data-id="${s.id}">${esc(s.title)} <span class="muted small">${esc(s.artist)}</span></li>`).join("");
    });
    $("#er", dlg)?.addEventListener("click", (e) => {
      const li = e.target.closest("[data-id]");
      if (!li) return;
      const song = S.songs.byId.get(li.dataset.id);
      sel = { song, diff: song.c.MAS ? "MAS" : Object.keys(song.c).pop() };
      draw();
    });
  };
  draw();
  dlg.onclose = async () => {
    const v = dlg.returnValue;
    if (!sel || (v !== "ok" && v !== "del")) return;
    const diff = $("#ed", dlg)?.value ?? sel.diff;
    const newKey = `${sel.song.id}|${diff}`;
    try {
      if (v === "del") {
        if (!confirm("このスコアを削除しますか？")) return;
        await deleteScore(key);
        toast("削除しました");
      } else {
        const s = Number($("#es", dlg).value);
        if (!Number.isInteger(s) || s < 0 || s > 1010000) return toast("スコアが不正です");
        const labs = { clear: $("#ec", dlg).value, combo: $("#ef", dlg).value,
          chain: $("#ech", dlg).value };
        // 開いた譜面と違う譜面に保存するときは、そこにある記録（入力欄には出ていない）を黙って消さない
        const there = key !== newKey ? me().scores[newKey] : null;
        if (there != null && !confirm(`「${sel.song.title}」${diff} には ${num(there)} が登録済みです。クリアやコンボのラベルも含めて、入力した内容（${num(s)}）で上書きしますか？`)) return;
        if (cur != null && key !== newKey) await deleteScore(key);
        await putChart(newKey, s, labs);
        toast("保存しました");
      }
      render();
    } catch (e) { toast("失敗: " + e.message, 6000); }
  };
  dlg.returnValue = "";
  dlg.showModal();
}

// ---------------------------------------------------------------- Firestore 書き込み
// 書き込みはすべて、サーバーの今のデータを読み直してから、変える項目だけを1件ずつ指定して行う。
// ・マップを丸ごと送らないので、ほかの曲のスコアやラベルを巻き込んで消すことがない
// ・比べる相手はサーバーの今の値なので、開きっぱなしの古いタブから保存しても、新しいデータを下げない
const myRef = () => doc(db, "users", S.user.uid);

function readMine(snap) {
  if (!snap.exists()) throw Object.assign(new Error("データが見つかりません。ページを開き直してください"), { code: "not-found" });
  const v = snap.data();
  return { scores: { ...(v.scores ?? {}) }, labels: { ...(v.labels ?? {}) }, pending: { ...(v.pending ?? {}) } };
}

// サーバーの最新の状態で、手元のデータを置き換える
function syncMine(v) {
  const u = me();
  u.scores = v.scores; u.labels = v.labels; u.held = v.pending;
}

function staleError() {
  return Object.assign(new Error("別の端末でこの譜面が更新されています。ページを開き直してから、もう一度操作してください"), { code: "stale" });
}

// ---- 更新履歴の記録
// users/{uid}/history/{ID} に、保存1回を1件として残す: { at, src, r: [保存前のレート, 保存後のレート], items: [{ k: "曲ID|難易度", o: 前のスコア, s: 今のスコア, l: 新しいラベル }] }
// スコアの保存とは別に書くので、履歴を書けなくてもスコアには影響しない。
// 書けなかった分（通信できない・ルールが未設定）は端末にためておき、次の保存かサイトを開いたときに送り直す
const queueKey = () => `chuni-history-${S.user?.uid}`;
function loadQueue() {
  try { const q = JSON.parse(localStorage.getItem(queueKey())); return Array.isArray(q) ? q : []; } catch (e) { return []; }
}
function saveQueue(q) {
  try { if (q.length) localStorage.setItem(queueKey(), JSON.stringify(q)); else localStorage.removeItem(queueKey()); return true; }
  catch (e) { return false; }
}
const HISTORY_MAX = 2000;   // 1件の上限（Firestore の1ドキュメント 1MB に収める）

// before は保存する前の全スコア。同じ楽曲データで前後のレートを計算するので、削除や定数の変更は増減に混ざらない
function recordHistory(src, items, before) {
  if (!items.length) return;
  const at = Date.now(), r = [framesOf({ scores: before }).total, framesOf(me()).total], add = [];
  for (let i = 0; i < items.length; i += HISTORY_MAX) {
    add.push({ id: `${at}-${Math.random().toString(36).slice(2, 8)}`, entry: { at: at + i / HISTORY_MAX, src, r, items: items.slice(i, i + HISTORY_MAX) } });
  }
  // 端末に置けないとき（プライベートブラウズなど）は、その場で送る分だけにする
  if (saveQueue([...loadQueue(), ...add])) flushHistory(); else add.forEach((q) => sendHistory(q).catch(console.error));
}

const sendHistory = (q) => setDoc(doc(db, "users", S.user.uid, "history", q.id), q.entry);

async function flushHistory() {
  if (flushHistory.busy) return;
  flushHistory.busy = true;
  const uid = S.user?.uid;
  try {
    for (let q; S.user?.uid === uid && (q = loadQueue()[0]);) {
      await sendHistory(q);
      if (S.user?.uid === uid) saveQueue(loadQueue().filter((x) => x.id !== q.id));
    }
  } catch (e) { console.warn("更新履歴を送れませんでした。次の機会に送り直します", e); }
  finally { flushHistory.busy = false; }
}

// 取込の保存。スコアは高いときだけ、ラベルは良いほうを残す。保存した件数を返す
async function saveScores(upd, lupd = {}, hupd = {}) {
  if (!Object.keys(upd).length && !Object.keys(lupd).length && !Object.keys(hupd).length) return 0;
  const res = await runTransaction(db, async (tx) => {
    const v = readMine(await tx.get(myRef()));
    const args = [], changed = new Set(), before = { ...v.scores }, up = {};
    for (const [k, score] of Object.entries(upd)) {
      if (v.scores[k] != null && score <= v.scores[k]) continue;
      v.scores[k] = score; args.push(new FieldPath("scores", k), score); changed.add(k);
    }
    for (const [k, l] of Object.entries(lupd)) {
      const old = cleanLabels(v.labels[k]), nl = mergeLabels(old, l);
      if (sameLabels(old, nl)) continue;
      v.labels[k] = nl; args.push(new FieldPath("labels", k), nl); changed.add(k); up[k] = nl;
    }
    let held = 0;
    for (const [hk, h] of Object.entries(hupd)) {
      const old = v.pending[hk];
      const nh = { title: h.title, diff: h.diff, score: Math.max(h.score, old?.score ?? 0),
        labels: mergeLabels(old?.labels, h.labels), at: h.at ?? Date.now() };
      const ref = h.ref || old?.ref;
      if (ref) nh.ref = ref;
      v.pending[hk] = nh; args.push(new FieldPath("pending", hk), nh); held++;
    }
    if (args.length) tx.update(myRef(), ...args, "updatedAt", serverTimestamp());
    const items = [...changed].filter((k) => v.scores[k] != null)
      .map((k) => ({ k, o: before[k] ?? null, s: v.scores[k], ...(up[k] ? { l: up[k] } : {}) }));
    return { v, n: changed.size + held, items, before };
  });
  syncMine(res.v);
  recordHistory("import", res.items, res.before);
  return res.n;
}

// 保留中のスコアを正式なスコアにする。スコアは高いときだけ、ラベルは良いほうを残し、保留からは消す。
// 履歴は呼び出し側でまとめて残すので、変わった譜面（items）と反映前の全スコア（before）を返す
async function applyHeld(hk, key) {
  const { v, items, before } = await runTransaction(db, async (tx) => {
    const v = readMine(await tx.get(myRef()));
    const h = v.pending[hk], before = { ...v.scores };
    if (!h) return { v, items: [], before };   // ほかの端末ですでに反映済み
    const args = [];
    if (v.scores[key] == null || h.score > v.scores[key]) { v.scores[key] = h.score; args.push(new FieldPath("scores", key), h.score); }
    const old = cleanLabels(v.labels[key]), nl = mergeLabels(old, h.labels);
    const labelUp = !sameLabels(old, nl);
    if (labelUp) { v.labels[key] = nl; args.push(new FieldPath("labels", key), nl); }
    delete v.pending[hk];
    const items = args.length ? [{ k: key, o: before[key] ?? null, s: v.scores[key], ...(labelUp ? { l: nl } : {}) }] : [];
    tx.update(myRef(), ...args, new FieldPath("pending", hk), deleteField(), "updatedAt", serverTimestamp());
    return { v, items, before };
  });
  syncMine(v);
  return { items, before };
}

async function deleteHeld(hk) {
  await updateDoc(myRef(), new FieldPath("pending", hk), deleteField(), "updatedAt", serverTimestamp());
  delete me().held[hk];
}

// 手動の編集と削除は、画面に出ていた値のままのときだけ行う。
// 別の端末で同じ譜面が更新されていたら、上書きせずに止める
function sameChart(v, key, score, labels) {
  return (v.scores[key] ?? null) === (score ?? null) && sameLabels(cleanLabels(v.labels[key]), cleanLabels(labels));
}

// 1譜面のスコアとラベルをそのまま書き換える（手動編集用。ラベルを外すこともできる）
async function putChart(key, score, labels) {
  const l = cleanLabels(labels);
  const shown = { score: me().scores[key], labels: me().labels[key] };
  const { v, before } = await runTransaction(db, async (tx) => {
    const v = readMine(await tx.get(myRef()));
    if (!sameChart(v, key, shown.score, shown.labels)) throw staleError();
    const before = { ...v.scores };
    v.scores[key] = score;
    if (hasLabels(l)) v.labels[key] = l; else delete v.labels[key];
    tx.update(myRef(), new FieldPath("scores", key), score,
      new FieldPath("labels", key), hasLabels(l) ? l : deleteField(), "updatedAt", serverTimestamp());
    return { v, before };
  });
  syncMine(v);
  const labelUp = !sameLabels(cleanLabels(shown.labels), l);
  if (shown.score !== score || labelUp) recordHistory("edit", [{ k: key, o: shown.score ?? null, s: score, ...(labelUp ? { l } : {}) }], before);
}

async function deleteScore(key) {
  const shown = { score: me().scores[key], labels: me().labels[key] };
  const v = await runTransaction(db, async (tx) => {
    const v = readMine(await tx.get(myRef()));
    if (!sameChart(v, key, shown.score, shown.labels)) throw staleError();
    const args = [new FieldPath("scores", key), deleteField()];
    if (v.labels[key]) args.push(new FieldPath("labels", key), deleteField());
    delete v.scores[key]; delete v.labels[key];
    tx.update(myRef(), ...args, "updatedAt", serverTimestamp());
    return v;
  });
  syncMine(v);
}

// ---------------------------------------------------------------- ブックマークレットからの受け取り
// URL: ...#import=<z|j><base64url>   z = gzip 圧縮JSON, j = 非圧縮JSON
async function captureHashImport() {
  const m = location.hash.match(/^#import=([zj])(.+)$/);
  if (!m) return;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const b64 = m[2].replace(/-/g, "+").replace(/_/g, "/");
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    let text;
    if (m[1] === "z") {
      const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
      text = await new Response(stream).text();
    } else text = new TextDecoder().decode(bin);
    JSON.parse(text);
    sessionStorage.setItem("pendingImport", text); // ログイン・楽曲読込後に onAuthStateChanged 側で処理
    if (!auth.currentUser) toast("取込データを受け取りました。ログインするとプレビューを表示します", 5000);
  } catch (e) { toast("取込データの読み取りに失敗: " + e.message, 6000); }
}
