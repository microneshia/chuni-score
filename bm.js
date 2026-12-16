// CHUNITHM-NET 上で実行するスコア取得スクリプト（ブックマークレットから読み込まれる）
// 取得したデータは圧縮して URL の # 以降に載せ、スコア管理サイトへ移動して渡す。
// （# 以降はサーバーに送信されないので、GitHub にもデータは届かない）
(function () {
  "use strict";
  const SITE = new URL(".", document.currentScript ? document.currentScript.src : location.href).href;
  const BASE = "/chuni-mobile/html/mobile/";
  const DIFF_MAP = { basic: "BAS", advanced: "ADV", expert: "EXP", master: "MAS", ultimate: "ULT", ultima: "ULT" };

  // スコア管理サイト上（使い方ページ等）で実行された → 登録テスト成功
  if (location.href.indexOf(SITE) === 0) {
    alert("✅ ブックマークレットは正しく登録されています。\nCHUNITHM-NET のプレイ履歴ページで実行してください。");
    return;
  }
  if (!/chunithm-net\.com$/.test(location.hostname)) {
    alert("CHUNITHM-NET にログインした状態で実行してください。");
    return;
  }
  if (document.getElementById("csm-panel")) return;

  // ------------------------------------------------------------ 共通
  const parseScore = (t) => {
    const s = String(t || "").replace(/[,\s]/g, "");
    return /^\d+$/.test(s) ? parseInt(s, 10) : null;
  };
  const diffFromImg = (img) => {
    const src = img ? img.getAttribute("src") || img.getAttribute("data-original") || "" : "";
    const m = src.match(/musiclevel_([a-z]+)\.png/i);
    return m ? DIFF_MAP[m[1].toLowerCase()] || "" : "";
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // プレイ結果のアイコン → ラベル。CHUNITHM-NET の images/icon_*.png の実在を確認済み
  // ランク（icon_rank_N）はスコアから分かり、icon_task は課題曲の印なので読まない
  const CLEAR_ICON = { failed: "FAILED", clear: "CLEAR", course_clear: "CLEAR", hard: "HARD", brave: "BRAVE", absolute: "ABSOLUTE",
    absolutep: "ABSOLUTE+", catastrophy: "CATASTROPHY" };
  const COMBO_ICON = { fullcombo: "FC", alljustice: "AJ", alljusticecritical: "AJC" };
  const CHAIN_ICON = { fullchain2: "GOLD", fullchain: "PLATINUM", fullchain_r: "RAINBOW" };
  const CLEAR_ORDER = ["FAILED", "CLEAR", "HARD", "BRAVE", "ABSOLUTE", "ABSOLUTE+", "CATASTROPHY"];
  const COMBO_ORDER = ["FC", "AJ", "AJC"];
  const CHAIN_ORDER = ["GOLD", "PLATINUM", "RAINBOW"];
  function labelsOf(box) {
    const L = {};
    box.querySelectorAll(".play_musicdata_icon img").forEach((img) => {
      const m = (img.getAttribute("src") || "").match(/icon_([a-z0-9_]+)\.png/i);
      if (!m) return;
      const k = m[1].toLowerCase();
      if (CLEAR_ICON[k]) L.clear = CLEAR_ICON[k];
      else if (COMBO_ICON[k]) L.combo = COMBO_ICON[k];
      else if (CHAIN_ICON[k]) L.chain = CHAIN_ICON[k];
    });
    return L;
  }
  // 同じ譜面のラベルは、それぞれ良いほうを残す
  const better = (order, a, b) => (order.indexOf(b) > order.indexOf(a) ? b : a);
  function mergeLabels(a, b) {
    const out = Object.assign({}, a);
    if (b.clear) out.clear = a.clear ? better(CLEAR_ORDER, a.clear, b.clear) : b.clear;
    if (b.combo) out.combo = a.combo ? better(COMBO_ORDER, a.combo, b.combo) : b.combo;
    if (b.chain) out.chain = a.chain ? better(CHAIN_ORDER, a.chain, b.chain) : b.chain;
    return out;
  }

  // ジャケット画像のファイル名（16桁の英数字）。楽曲データの jacket と同じなので曲の特定に使う
  const jacketOf = (box) => {
    const img = box.querySelector(".play_jacket_img img");
    const src = img ? img.getAttribute("data-original") || img.getAttribute("src") || "" : "";
    const m = src.match(/\/([0-9a-f]{16})\.(?:jpg|png|webp)/i);
    return m ? m[1].toLowerCase() : "";
  };

  // プレイ履歴（拡張機能と同じ抽出ロジック）。1件 = [曲名, 難易度, スコア, ラベル, 曲の手がかり]
  // 曲の手がかり：{ j: ジャケットID } または { i: 公式の曲番号 }。サイト側はこれで曲を特定し、無ければ曲名で探す
  function parsePlaylog(doc) {
    const out = [];
    let skipped = 0;
    doc.querySelectorAll(".frame02.w400").forEach((b) => {
      const t = b.querySelector(".play_musicdata_title");
      const s = b.querySelector(".play_musicdata_score_text");
      if (!t || !s) return;
      const diff = diffFromImg(b.querySelector(".play_track_result img"));
      const score = parseScore(s.textContent);
      if (!diff) { skipped++; return; }               // WORLD'S END 等
      const j = jacketOf(b);
      if (score !== null) out.push([t.textContent.trim(), diff, score, labelsOf(b), j ? { j } : null]);
    });
    return { out, skipped };
  }

  // ページを取得して DOM にする
  async function getDoc(url, body) {
    const res = await fetch(url, body
      ? { method: "POST", credentials: "include", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body }
      : { credentials: "include", cache: "no-cache" });
    if (res.status === 503) throw new Error("CHUNITHM-NET はメンテナンス中です");
    const html = await res.text();
    if (html.includes("再度ログインしてください")) {
      throw new Error("CHUNITHM-NET のログインが切れています。ログインし直してから実行してください");
    }
    const doc = new DOMParser().parseFromString(html, "text/html");
    return { res, doc, html };
  }

  // ------------------------------------------------------------ ランキングから取得（無料コースでも使える）
  // ランキング → 楽曲別 → 難易度 の一覧（曲名・レベル・曲番号のみ）から対象の譜面を選び、
  // 各譜面のランキング詳細ページにある「HIGH SCORE」を1件ずつ読む。未プレイは 0 になっている。
  const RANK_DIFFS = [["Basic", "BAS"], ["Advanced", "ADV"], ["Expert", "EXP"], ["Master", "MAS"], ["Ultima", "ULT"]];
  // レベル画像 level_N.png の N → 表示レベル。全譜面の定数と照合して確認済み
  // N = 0〜5 が 1〜6、N = 6 以降は 7, 7+, 8, 8+, … と2段ずつで、N = 24 が 16
  const LEVEL_MAX = 24;
  const levelName = (n) => (n <= 5 ? String(n + 1) : `${7 + Math.floor((n - 6) / 2)}${(n - 6) % 2 ? "+" : ""}`);
  const levelOf = (form) => {
    const img = form.querySelector(".music_level_name img");
    const m = ((img && img.getAttribute("src")) || "").match(/level_(\d+)\.png/);
    return m ? Number(m[1]) : -1;
  };

  function rankingOptions() {
    const box = document.createElement("div");
    box.id = "csm-rk";
    box.className = "csm-box";
    const lvOpts = (sel) => {
      const o = [];
      for (let n = 0; n <= LEVEL_MAX; n++) o.push(`<option value="${n}" ${n === sel ? "selected" : ""}>${levelName(n)}</option>`);
      return o.join("");
    };
    const chip = (type, name, v, label, on) =>
      `<label><input type="${type}" name="${name}" value="${v}" ${on ? "checked" : ""}><span>${label}<i class="csm-ord"></i></span></label>`;
    box.innerHTML =
      `<div class="csm-row"><span>難易度</span><div class="csm-chips">` +
      RANK_DIFFS.map(([k, d]) => chip("checkbox", "csm-diff", k, d, d === "MAS" || d === "ULT")).join("") + `</div></div>` +
      `<div class="csm-row"><span>レベル</span><div class="csm-range"><select id="csm-lv">${lvOpts(20)}</select>〜` +
      `<select id="csm-lv2">${lvOpts(LEVEL_MAX)}</select></div></div>` +
      `<div class="csm-row"><span>対象</span><div class="csm-seg">` +
      chip("radio", "csm-flt", "all", "すべて", true) + chip("radio", "csm-flt", "new", "未登録") + chip("radio", "csm-flt", "reg", "登録済み") +
      `</div></div>` +
      `<div class="csm-row"><span>間隔</span><div><select id="csm-wait">` +
      [[100, "0.1秒"], [300, "0.3秒"], [500, "0.5秒"], [1000, "1秒"]].map(([v, l]) =>
        `<option value="${v}" ${v === 100 ? "selected" : ""}>${l}</option>`).join("") + `</select></div></div>` +
      `<p class="csm-note">1譜面ずつ順番に読み込みます。エラーが続くときは間隔を長くしてください。` +
      `未登録・登録済みで絞るときは、サイトの登録状況を確認する小さなウィンドウが開きます。</p>` +
      btn("csm-rk-go", "この条件で取得を開始", true, true);
    // 難易度は押した順を覚え、同じ曲ではその順に読む。番号をボタンに表示する
    const order = ["Master", "Ultima"];
    const showOrder = () => box.querySelectorAll('input[name="csm-diff"]').forEach((c) => {
      const n = order.indexOf(c.value);
      c.parentElement.querySelector(".csm-ord").textContent = n >= 0 && order.length > 1 ? String(n + 1) : "";
    });
    box.querySelectorAll('input[name="csm-diff"]').forEach((c) => c.addEventListener("change", () => {
      const i = order.indexOf(c.value);
      if (c.checked && i < 0) order.push(c.value);
      if (!c.checked && i >= 0) order.splice(i, 1);
      showOrder();
    }));
    showOrder();
    box.diffOrder = () => order.slice();
    return box;
  }

  // サイトの bridge.html をポップアップで開き、登録済みの「公式の曲番号|難易度」一覧を受け取る。
  // ポップアップを止められないよう、ボタンを押した処理の中で await より前に呼ぶこと
  function requestRegistered(status) {
    const origin = new URL(SITE).origin;
    const w = window.open(SITE + "bridge.html", "csm-bridge", "width=420,height=560");
    if (!w) return Promise.reject(new Error("ポップアップがブロックされました。許可してから、もう一度実行してください"));
    status("サイトで登録状況を確認中… 開いたウィンドウでログインを求められたらログインしてください");
    return new Promise((resolve, reject) => {
      const done = () => { clearTimeout(timer); window.removeEventListener("message", onMsg); };
      const timer = setTimeout(() => {
        done();
        reject(new Error("サイトから登録状況を受け取れませんでした。サイトにログインしてから、もう一度実行してください"));
      }, 180000);
      function onMsg(e) {
        if (e.origin !== origin || !e.data) return;
        if (e.data.type === "csm-registered") { done(); resolve(new Set(e.data.keys)); }
        else if (e.data.type === "csm-error") { done(); reject(new Error(e.data.message)); }
      }
      window.addEventListener("message", onMsg);
    });
  }

  // filter: "all" すべて / "new" 未登録 / "reg" 登録済み。registered はサイトの登録済み一覧（"all" のときは null）
  // progress: 進捗表示を更新する関数。null を渡すと消す
  async function fetchRanking(diffKeys, minLevel, maxLevel, filter, registered, wait, status, setStop, progress) {
    status("ランキングのページを確認中…");
    const top = await getDoc(BASE + "ranking/");
    const tokenEl = top.doc.querySelector('input[name="token"]');
    if (!tokenEl) throw new Error("ランキングのページを読めませんでした。CHUNITHM-NET にログインし直してから実行してください");

    // 1) 難易度ごとの一覧から対象譜面を集める
    const targets = [];
    for (const [n, key] of diffKeys.entries()) {
      const diff = RANK_DIFFS.find(([k]) => k === key)[1];
      status(`${diff} の曲一覧を取得中…`);
      progress({ phase: "list", step: n, steps: diffKeys.length, diff, found: targets.length });
      const body = new URLSearchParams({ genre: "99", token: tokenEl.value }).toString();
      const page = await getDoc(BASE + "ranking/send" + key, body);
      page.doc.querySelectorAll("form").forEach((f) => {
        const t = f.querySelector(".music_title");
        if (!t || !/sendRankingDetail/.test(f.getAttribute("action") || "")) return;
        const lv = levelOf(f);
        if (lv < minLevel || lv > maxLevel) return;
        const params = new URLSearchParams();
        f.querySelectorAll("input[name]").forEach((i) => params.set(i.name, i.value));
        if (registered) {
          const isReg = registered.has(`${params.get("idx")}|${diff}`);
          if ((filter === "new" && isReg) || (filter === "reg" && !isReg)) return;
        }
        targets.push({ title: t.textContent.trim(), diff, lv, rankOrder: n, level: levelName(lv),
          url: new URL(f.getAttribute("action"), page.res.url).href, params });
      });
      await sleep(Math.max(wait, 300));
    }
    progress(null);
    if (!targets.length) { status("条件に合う譜面がありませんでした"); return null; }
    // 読む順番：同じ曲（公式の曲番号が同じ）をまとめ、その中は指定した難易度の順。
    // 曲どうしは、含まれる譜面の一番高いレベルが高い曲から（途中で止めてもレートに効く譜面が先にそろう）
    const songs = new Map();
    for (const t of targets) {
      const id = t.params.get("idx") || t.title;
      if (!songs.has(id)) songs.set(id, { top: -1, first: songs.size, items: [] });
      const g = songs.get(id);
      g.items.push(t);
      g.top = Math.max(g.top, t.lv);
    }
    targets.length = 0;
    [...songs.values()].sort((a, b) => b.top - a.top || a.first - b.first)
      .forEach((g) => targets.push(...g.items.sort((a, b) => a.rankOrder - b.rankOrder)));

    // 1譜面あたり、応答の待ち時間 約0.2秒 + 間隔
    const min = Math.max(1, Math.round(targets.length * (wait + 200) / 60000));
    if (!confirm(`${targets.length} 譜面を1件ずつ読み込みます。約 ${min} 分かかります。\n途中で「中断して取り込む」を押すと、そこまでの分を取り込めます。開始しますか？`)) {
      status("キャンセルしました");
      return null;
    }

    // 2) 1譜面ずつ詳細を読む（サーバー側で状態を持つため並列にはしない）
    let stop = false;
    setStop(() => { stop = true; });
    // 詳細ページを読み、HIGH SCORE 欄があればその値（未プレイは 0）を返す。欄が無いときはエラー扱い
    const readScore = async (t) => {
      const d = await getDoc(t.url, t.params.toString());
      const s = d.doc.querySelector(".rank_playdata_highscore .text_b");
      if (!s) throw new Error("ランキングの詳細ページを読めませんでした");
      return parseScore(s.textContent) || 0;
    };
    const out = [];
    let failed = "";
    const t0 = Date.now();
    for (let i = 0; i < targets.length && !stop; i++) {
      const t = targets[i];
      status("");
      // 残り時間は、ここまでの1譜面あたりの平均から見積もる
      const per = i ? (Date.now() - t0) / i : wait + 200;
      progress({ phase: "detail", i, total: targets.length, found: out.length, cur: t,
        eta: Math.round(per * (targets.length - i) / 1000), recent: out.slice(-3).reverse() });
      let score;
      try { score = await readScore(t); }
      catch (e) {
        // 一度だけ少し待ってやり直す。ログイン切れはやり直さない
        if (/ログイン/.test(e.message)) { failed = e.message; break; }
        status(`読み込みに失敗したので、3秒待ってやり直します… ${i + 1} / ${targets.length}`);
        await sleep(3000);
        try { score = await readScore(t); }
        catch (e2) { failed = e2.message; break; }
      }
      if (score) out.push([t.title, t.diff, score, null, t.params.get("idx") ? { i: t.params.get("idx") } : null]);
      await sleep(wait);
    }
    progress(null);
    if (failed) {
      status(`${failed}。ここまでのスコアあり ${out.length} 件`);
      if (!out.length || !confirm(`${failed}。\nここまでに読めた ${out.length} 件を取り込みますか？`)) return null;
      return out;
    }
    status(`${stop ? "中断しました。" : ""}スコアあり ${out.length} 件`);
    return out;
  }

  // ------------------------------------------------------------ 送信
  async function send(records, src) {
    // 同じ曲・同じ難易度は最高スコアだけ残す
    const best = new Map();
    records.forEach((r) => {
      const k = r[0] + "|" + r[1];
      const cur = best.get(k);
      if (!cur) { best.set(k, r.slice()); return; }
      if (r[2] > cur[2]) cur[2] = r[2];
      if (r[3]) cur[3] = mergeLabels(cur[3] || {}, r[3]);
      if (!cur[4] && r[4]) cur[4] = r[4];
    });
    // 空のラベルや手がかりは送らない（URL を短くするため）
    records = Array.from(best.values()).map((r) => {
      const x = [r[0], r[1], r[2], r[3] && Object.keys(r[3]).length ? r[3] : 0];
      if (r[4]) x.push(r[4]);
      return x[3] || x[4] ? x : x.slice(0, 3);
    });
    if (!records.length) { status("取得できたスコアが 0 件でした。"); return; }
    const json = JSON.stringify({ v: 1, src, at: new Date().toISOString(), r: records });
    let bytes = new TextEncoder().encode(json), kind = "j";
    if (typeof CompressionStream !== "undefined") {
      const st = new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"));
      bytes = new Uint8Array(await new Response(st).arrayBuffer());
      kind = "z";
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    if (confirm(`${records.length} 件のスコアを取得しました。スコア管理サイトへ移動して取り込みますか？`)) {
      location.href = SITE + "#import=" + kind + b64;
    }
  }

  // ------------------------------------------------------------ 見た目（サイトと同じ配色・部品。端末のライト／ダーク設定に合わせる）
  const CSS = `
#csm-panel{--bg:#f5f4f0;--panel:#fff;--sunk:#efede7;--line:#e2dfd7;--line-strong:#cfcbc1;--fg:#1d1e22;--fg-soft:#3c3e45;--mut:#74767d;--acc:#2f4b8f;
  position:fixed;left:10px;right:10px;bottom:10px;z-index:2147483647;max-width:420px;margin:0 auto;box-sizing:border-box;
  background:var(--panel);color:var(--fg);border:1px solid var(--line);border-radius:12px;box-shadow:0 18px 48px rgba(0,0,0,.28);
  font:14px/1.6 "M PLUS 2","Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;text-align:left;-webkit-font-smoothing:antialiased;max-height:calc(100vh - 20px);overflow:auto}
@media (prefers-color-scheme:dark){#csm-panel{--bg:#131417;--panel:#1b1c20;--sunk:#16171a;--line:#2a2b31;--line-strong:#3a3c43;
  --fg:#e8e6e1;--fg-soft:#c9c7c2;--mut:#8e9097;--acc:#a8b8e6;box-shadow:0 18px 48px rgba(0,0,0,.6)}}
#csm-panel *{box-sizing:border-box;font:inherit;letter-spacing:normal;text-shadow:none}
#csm-panel .csm-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--line)}
#csm-panel .csm-brand{font-family:"Barlow Semi Condensed","M PLUS 2",sans-serif;font-weight:700;font-size:17px;letter-spacing:0;color:var(--fg)}
#csm-panel .csm-brand::after{content:"";display:inline-block;width:5px;height:5px;margin-left:3px;border-radius:50%;background:var(--acc);vertical-align:1px}
#csm-panel .csm-sub{color:var(--mut);font-size:12px}
#csm-panel .csm-x{margin-left:auto;width:28px;height:28px;padding:0;border:1px solid var(--line);border-radius:8px;background:transparent;
  color:var(--fg-soft);font-size:16px;line-height:1;cursor:pointer}
#csm-panel .csm-body{padding:12px 14px 14px}
#csm-panel .csm-btn{display:block;width:100%;margin:0 0 8px;padding:10px 14px;border:1px solid var(--line-strong);border-radius:8px;
  background:var(--panel);color:var(--fg);font-size:14px;font-weight:600;cursor:pointer;text-align:center}
#csm-panel .csm-btn.primary{background:var(--fg);border-color:var(--fg);color:var(--panel)}
#csm-panel .csm-btn:disabled{opacity:.4;cursor:default}
#csm-panel .csm-btn[aria-expanded="true"]{border-color:var(--fg)}
#csm-panel .csm-hint{margin:-2px 0 10px;font-size:12px;color:var(--mut)}
#csm-panel a{color:var(--acc);text-decoration:underline;text-underline-offset:3px}
#csm-panel .csm-box{margin:4px 0 10px;padding:12px;background:var(--sunk);border-radius:8px}
#csm-panel .csm-row{display:grid;grid-template-columns:4.5em 1fr;align-items:center;gap:8px;margin:0 0 10px}
#csm-panel .csm-row > span{font-size:12px;color:var(--mut)}
#csm-panel .csm-chips,#csm-panel .csm-seg{display:flex;flex-wrap:wrap;gap:4px}
#csm-panel .csm-chips label,#csm-panel .csm-seg label{position:relative;cursor:pointer;margin:0}
#csm-panel .csm-chips input,#csm-panel .csm-seg input{position:absolute;opacity:0;width:0;height:0;margin:0}
#csm-panel .csm-chips span,#csm-panel .csm-seg span{display:inline-block;padding:3px 9px;border:1px solid var(--line-strong);border-radius:6px;
  font-size:12px;font-weight:600;color:var(--mut);background:var(--panel)}
#csm-panel .csm-chips input:checked + span,#csm-panel .csm-seg input:checked + span{background:var(--fg);border-color:var(--fg);color:var(--panel)}
#csm-panel .csm-ord{font-style:normal;font-size:10px;margin-left:3px;opacity:.75;vertical-align:1px}
#csm-panel .csm-ord:empty{display:none}
#csm-panel .csm-chips input:focus-visible + span,#csm-panel .csm-seg input:focus-visible + span{outline:2px solid var(--acc);outline-offset:1px}
#csm-panel select{appearance:auto;-webkit-appearance:menulist;height:auto;margin:0;padding:4px 6px;border:1px solid var(--line-strong);
  border-radius:6px;background:var(--panel);color:var(--fg);font-size:14px}
#csm-panel .csm-range{display:flex;align-items:center;gap:6px;color:var(--mut)}
#csm-panel .csm-note{margin:0 0 10px;font-size:11px;line-height:1.6;color:var(--mut)}
#csm-panel .csm-box .csm-btn{margin:0}
#csm-panel .csm-st{min-height:1.4em;font-size:12px;color:var(--fg-soft)}
#csm-panel .csm-st:empty{display:none}
#csm-panel .csm-diag{margin-top:8px}
#csm-panel .csm-pg{margin:4px 0 10px;padding:12px;border:1px solid var(--line);border-radius:8px}
#csm-panel .csm-pg[hidden],#csm-panel .csm-box[hidden]{display:none}
#csm-panel .csm-pg-bar{height:6px;border-radius:3px;background:var(--sunk);overflow:hidden;margin-bottom:8px}
#csm-panel .csm-pg-bar i{display:block;height:100%;width:0;background:var(--fg);transition:width .2s}
#csm-panel .csm-pg-nums{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 12px;font-size:12px;color:var(--mut)}
#csm-panel .csm-pg-count{font-family:"Barlow Semi Condensed","M PLUS 2",sans-serif;font-size:18px;color:var(--fg)}
#csm-panel .csm-pg-eta{margin-left:auto}
#csm-panel .csm-pg-cur{margin-top:6px;font-size:13px;color:var(--fg-soft);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#csm-panel .csm-pg-recent{list-style:none;margin:6px 0 0;padding:0}
#csm-panel .csm-pg-recent:empty{display:none}
#csm-panel .csm-pg-recent li{display:flex;gap:8px;justify-content:space-between;padding:3px 0;border-top:1px solid var(--line);font-size:12px;color:var(--mut)}
#csm-panel .csm-pg-recent li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#csm-panel .csm-pg-recent li b{font-family:"Barlow Semi Condensed","M PLUS 2",sans-serif;color:var(--fg);font-weight:600}
@media (prefers-reduced-motion:reduce){#csm-panel .csm-pg-bar i{transition:none}}`;
  // サイトと同じ書体を読み込む（Google Fonts）
  if (!document.getElementById("csm-font")) {
    const lk = document.createElement("link");
    lk.id = "csm-font";
    lk.rel = "stylesheet";
    lk.href = "https://fonts.googleapis.com/css2?family=M+PLUS+2:wght@400;500;700&family=Barlow+Semi+Condensed:wght@600;700&display=swap";
    document.head.appendChild(lk);
  }
  if (!document.getElementById("csm-style")) {
    const st = document.createElement("style");
    st.id = "csm-style";
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  // ------------------------------------------------------------ UI
  const onPlaylog = document.querySelectorAll(".play_musicdata_title").length > 0;
  const btn = (id, label, enabled = true, primary = false) =>
    `<button type="button" id="${id}" class="csm-btn${primary ? " primary" : ""}" ${enabled ? "" : "disabled"}>${label}</button>`;

  const panel = document.createElement("div");
  panel.id = "csm-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "chuni-score スコア取込");
  panel.innerHTML =
    `<div class="csm-head"><span class="csm-brand">chuni-score</span><span class="csm-sub">スコア取込</span>` +
    `<button type="button" class="csm-x" id="csm-x" aria-label="閉じる">×</button></div>` +
    `<div class="csm-body">` +
    btn("csm-log", "プレイ履歴から取得", onPlaylog, onPlaylog) +
    (onPlaylog ? "" : `<p class="csm-hint"><a href="${BASE}record/playlog">プレイ履歴ページ</a>を開いて、もう一度実行すると使えます</p>`) +
    btn("csm-rank", "ランキングから取得", true, !onPlaylog) +
    `<div id="csm-pg" class="csm-pg" hidden>` +
    `<div class="csm-pg-bar"><i></i></div>` +
    `<div class="csm-pg-nums"><b class="csm-pg-count"></b><span class="csm-pg-found"></span><span class="csm-pg-eta"></span></div>` +
    `<div class="csm-pg-cur"></div><ul class="csm-pg-recent"></ul></div>` +
    `<div id="csm-st" class="csm-st" role="status"></div></div>`;
  document.body.appendChild(panel);

  // CHUNITHM-NET のスマホ向けページは幅 552px で作られ、スマホでは全体が縮小表示される。
  // パネルだけその縮小分を戻して、どの端末でも普通の文字の大きさで見えるようにする
  const fit = () => {
    const vv = window.visualViewport;
    const sc = vv && vv.scale ? vv.scale : 1;
    panel.style.zoom = String(Math.min(2.5, Math.max(1, 1 / sc)));
  };
  fit();
  if (window.visualViewport) window.visualViewport.addEventListener("resize", fit);

  // 進捗表示。曲名などはページから読んだ文字なので textContent で入れる
  const fmtSec = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}分${String(sec % 60).padStart(2, "0")}秒` : `${sec}秒`);
  const progress = (p) => {
    const box = panel.querySelector("#csm-pg");
    // 1譜面ずつ読んでいる間は設定欄を畳み、進捗が画面に収まるようにする
    const opts = panel.querySelector("#csm-rk");
    if (opts) opts.hidden = !!p && p.phase === "detail";
    if (!p) { box.hidden = true; return; }
    box.hidden = false;
    const q = (c) => box.querySelector(c);
    if (p.phase === "list") {
      q(".csm-pg-bar i").style.width = `${Math.round((p.step / p.steps) * 100)}%`;
      q(".csm-pg-count").textContent = `曲一覧 ${p.step + 1} / ${p.steps}`;
      q(".csm-pg-found").textContent = `対象 ${p.found} 譜面`;
      q(".csm-pg-eta").textContent = "";
      q(".csm-pg-cur").textContent = `${p.diff} の曲一覧を取得中`;
      q(".csm-pg-recent").textContent = "";
      return;
    }
    q(".csm-pg-bar i").style.width = `${Math.round((p.i / p.total) * 100)}%`;
    q(".csm-pg-count").textContent = `${p.i + 1} / ${p.total}`;
    q(".csm-pg-found").textContent = `スコアあり ${p.found} 件`;
    q(".csm-pg-eta").textContent = `残り 約${fmtSec(p.eta)}`;
    q(".csm-pg-cur").textContent = `${p.cur.diff} ${p.cur.level}　${p.cur.title}`;
    const ul = q(".csm-pg-recent");
    ul.textContent = "";
    for (const [title, diff, score] of p.recent) {
      const li = document.createElement("li");
      const a = document.createElement("span"); a.textContent = `${diff}　${title}`;
      const b = document.createElement("b"); b.textContent = score.toLocaleString("ja-JP");
      li.append(a, b);
      ul.appendChild(li);
    }
  };
  const status = (m) => { panel.querySelector("#csm-st").textContent = m; };
  const run = (fn) => async () => {
    const bs = [...panel.querySelectorAll("button")], prev = bs.map((b) => b.disabled);
    bs.forEach((b) => (b.disabled = true));
    try { await fn(); } catch (e) { status("エラー: " + e.message); }
    bs.forEach((b, i) => (b.disabled = prev[i]));
  };

  panel.querySelector("#csm-x").onclick = () => {
    if (window.visualViewport) window.visualViewport.removeEventListener("resize", fit);
    panel.remove();
  };
  panel.querySelector("#csm-log").onclick = run(async () => {
    const { out, skipped } = parsePlaylog(document);
    status(`${out.length} 件取得。WORLD'S END などの ${skipped} 件は対象外です`);
    await send(out, "playlog");
  });
  panel.querySelector("#csm-rank").onclick = () => {
    const open = panel.querySelector("#csm-rk");
    const rankBtn = panel.querySelector("#csm-rank");
    if (open) { open.remove(); rankBtn.setAttribute("aria-expanded", "false"); return; }
    const box = rankingOptions();
    rankBtn.after(box);
    rankBtn.setAttribute("aria-expanded", "true");
    box.querySelector("#csm-rk-go").onclick = run(async () => {
      const keys = box.diffOrder();
      if (!keys.length) { status("難易度を1つ以上選んでください"); return; }
      let minLevel = Number(box.querySelector("#csm-lv").value);
      let maxLevel = Number(box.querySelector("#csm-lv2").value);
      if (minLevel > maxLevel) [minLevel, maxLevel] = [maxLevel, minLevel];
      // 上限が一番上（今の最高レベル）のときは上限なしにする。新バージョンでもっと高いレベルが増えても取りこぼさない
      if (maxLevel === LEVEL_MAX) maxLevel = Infinity;
      const filter = box.querySelector('input[name="csm-flt"]:checked').value;
      // ポップアップはここで開く（await より前でないとブロックされる）
      const registeredP = filter === "all" ? Promise.resolve(null) : requestRegistered(status);
      const registered = await registeredP;
      if (registered) status(`サイトの登録済み ${registered.size} 譜面を受け取りました`);
      let stopFn = null;
      const stopBtn = document.createElement("div");
      stopBtn.innerHTML = btn("csm-stop", "中断して取り込む");
      const wait = Number(box.querySelector("#csm-wait").value);
      const out = await fetchRanking(keys, minLevel, maxLevel, filter, registered, wait, status, (fn) => {
        stopFn = fn;
        panel.querySelector("#csm-st").after(stopBtn);
        stopBtn.querySelector("button").onclick = () => { stopFn(); stopBtn.querySelector("button").disabled = true; };
      }, progress).finally(() => { stopBtn.remove(); progress(null); });
      if (out && out.length) await send(out, "ranking");
      else if (out) status("スコアのある譜面がありませんでした");
    });
  };
})();
