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
  const CLEAR_ICON = { failed: "FAILED", clear: "CLEAR", hard: "HARD", brave: "BRAVE", absolute: "ABSOLUTE",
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

  // プレイ履歴（拡張機能と同じ抽出ロジック）。1件 = [曲名, 難易度, スコア, ラベル]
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
      if (score !== null) out.push([t.textContent.trim(), diff, score, labelsOf(b)]);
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
    box.style.cssText = "border-top:1px solid rgba(255,255,255,.2);margin-top:8px;padding-top:8px;font-size:13px";
    const lvOpts = (sel) => {
      const o = [];
      for (let n = 0; n <= LEVEL_MAX; n++) o.push(`<option value="${n}" ${n === sel ? "selected" : ""}>${levelName(n)}</option>`);
      return o.join("");
    };
    const sel = "color:#000;font-size:14px";
    const radio = (v, label, on) => `<label style="margin-right:10px;white-space:nowrap"><input type="radio" name="csm-flt" value="${v}" ` +
      `${on ? "checked" : ""}> ${label}</label>`;
    box.innerHTML =
      `<div style="margin-bottom:4px">取得する難易度</div>` +
      RANK_DIFFS.map(([k, d]) => `<label style="margin-right:8px;white-space:nowrap"><input type="checkbox" value="${k}" ` +
        `${d === "MAS" || d === "ULT" ? "checked" : ""}> ${d}</label>`).join("") +
      `<div style="margin:6px 0">レベル <select id="csm-lv" style="${sel}">${lvOpts(20)}</select> 〜 ` +
      `<select id="csm-lv2" style="${sel}">${lvOpts(LEVEL_MAX)}</select></div>` +
      `<div style="margin:6px 0">${radio("all", "すべて", true)}${radio("new", "未登録")}${radio("reg", "登録済み")}</div>` +
      `<div style="margin:6px 0">間隔 <select id="csm-wait" style="${sel}">` +
      [[100, "0.1秒"], [300, "0.3秒"], [500, "0.5秒"], [1000, "1秒"]].map(([v, l]) =>
        `<option value="${v}" ${v === 100 ? "selected" : ""}>${l}</option>`).join("") + `</select></div>` +
      `<div style="font-size:11px;opacity:.75">1譜面ずつ順番に読み込みます。エラーが続くときは間隔を長くしてください。` +
      `未登録・登録済みで絞るときは、サイトの登録状況を確認する小さなウィンドウが開きます。</div>` +
      btn("csm-rk-go", "この条件で取得を開始");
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
  async function fetchRanking(diffKeys, minLevel, maxLevel, filter, registered, wait, status, setStop) {
    status("ランキングのページを確認中…");
    const top = await getDoc(BASE + "ranking/");
    const tokenEl = top.doc.querySelector('input[name="token"]');
    if (!tokenEl) throw new Error("ランキングのページを読めませんでした。CHUNITHM-NET にログインし直してから実行してください");

    // 1) 難易度ごとの一覧から対象譜面を集める
    const targets = [];
    for (const key of diffKeys) {
      const diff = RANK_DIFFS.find(([k]) => k === key)[1];
      status(`${diff} の曲一覧を取得中…`);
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
        targets.push({ title: t.textContent.trim(), diff, url: new URL(f.getAttribute("action"), page.res.url).href, params });
      });
      await sleep(Math.max(wait, 300));
    }
    if (!targets.length) { status("条件に合う譜面がありませんでした"); return null; }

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
    for (let i = 0; i < targets.length && !stop; i++) {
      const t = targets[i];
      status(`${i + 1} / ${targets.length} 読み込み中… スコアあり ${out.length} 件`);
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
      if (score) out.push([t.title, t.diff, score]);
      await sleep(wait);
    }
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
    });
    records = Array.from(best.values()).map((r) => (r[3] && Object.keys(r[3]).length ? r : r.slice(0, 3)));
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

  // ------------------------------------------------------------ UI
  const onPlaylog = document.querySelectorAll(".play_musicdata_title").length > 0;

  const panel = document.createElement("div");
  panel.id = "csm-panel";
  panel.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;background:#1d2230;color:#fff;" +
    "border-radius:12px;padding:12px;font:14px/1.5 sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5);max-width:420px;margin:auto";
  const btn = (id, label, enabled = true) =>
    `<button id="${id}" ${enabled ? "" : "disabled"} style="display:block;width:100%;margin:6px 0;padding:10px;border:0;border-radius:8px;` +
    `font-size:14px;font-weight:bold;color:#fff;background:${enabled ? "#ff5a00" : "#555"}">${label}</button>`;
  panel.innerHTML =
    `<div style="font-weight:bold;margin-bottom:4px">スコア取込</div>` +
    btn("csm-log", "プレイ履歴から取得", onPlaylog) +
    (onPlaylog ? "" : `<div style="font-size:12px;opacity:.8">→ <a style="color:#8cf" href="${BASE}record/playlog">プレイ履歴ページ</a>を開いて、もう一度実行してください</div>`) +
    btn("csm-rank", "ランキングから取得") +
    `<div id="csm-st" style="font-size:12px;opacity:.85;min-height:1.5em"></div>` +
    `<button id="csm-x" style="background:none;border:0;color:#aaa;width:100%;padding:6px">閉じる</button>`;
  document.body.appendChild(panel);
  const status = (m) => { panel.querySelector("#csm-st").textContent = m; };
  const run = (fn) => async () => {
    const bs = [...panel.querySelectorAll("button")], prev = bs.map((b) => b.disabled);
    bs.forEach((b) => (b.disabled = true));
    try { await fn(); } catch (e) { status("エラー: " + e.message); }
    bs.forEach((b, i) => (b.disabled = prev[i]));
  };

  panel.querySelector("#csm-x").onclick = () => panel.remove();
  panel.querySelector("#csm-log").onclick = run(async () => {
    const { out, skipped } = parsePlaylog(document);
    status(`${out.length} 件取得。WORLD'S END などの ${skipped} 件は対象外です`);
    await send(out, "playlog");
  });
  panel.querySelector("#csm-rank").onclick = () => {
    if (panel.querySelector("#csm-rk")) return;
    const box = rankingOptions();
    panel.querySelector("#csm-st").before(box);
    box.querySelector("#csm-rk-go").onclick = run(async () => {
      const keys = [...box.querySelectorAll("input[type=checkbox]:checked")].map((c) => c.value);
      if (!keys.length) { status("難易度を1つ以上選んでください"); return; }
      let minLevel = Number(box.querySelector("#csm-lv").value);
      let maxLevel = Number(box.querySelector("#csm-lv2").value);
      if (minLevel > maxLevel) [minLevel, maxLevel] = [maxLevel, minLevel];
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
      }).finally(() => stopBtn.remove());
      if (out && out.length) await send(out, "ranking");
      else if (out) status("スコアのある譜面がありませんでした");
    });
  };
})();
