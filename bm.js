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
    alert("CHUNITHM-NET（new.chunithm-net.com）にログインした状態で実行してください。");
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

  // プレイ履歴（拡張機能と同じ抽出ロジック）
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
      if (score !== null) out.push([t.textContent.trim(), diff, score]);
    });
    return { out, skipped };
  }

  // 楽曲別レコード一覧（ジャンル別/レベル別ページ）。※ 実機未検証
  function parseMusicList(doc, fallbackDiff) {
    const out = [];
    doc.querySelectorAll(".musiclist_box").forEach((b) => {
      const t = b.querySelector(".music_title");
      const s = b.querySelector(".play_musicdata_highscore .text_b") || b.querySelector(".text_b");
      if (!t || !s) return;                             // 未プレイ
      const m = (b.className || "").match(/bg_(basic|advanced|expert|master|ultima)/);
      const diff = m ? DIFF_MAP[m[1]] : fallbackDiff;
      const score = parseScore(s.textContent);
      if (diff && score) out.push([t.textContent.trim(), diff, score]);
    });
    return out;
  }

  function token() {
    const c = document.cookie.match(/(?:^|;\s*)_t=([^;]+)/);
    if (c) return decodeURIComponent(c[1]);
    const i = document.querySelector('input[name="token"]');
    return i ? i.value : "";
  }

  // 全難易度のハイスコアを取得（※ 実験的・実機未検証）
  async function fetchAll(status) {
    const t = token();
    if (!t) throw new Error("トークンが見つかりません（CHUNITHM-NETにログインしてから実行してください）");
    const list = [["sendBasic", "BAS"], ["sendAdvanced", "ADV"], ["sendExpert", "EXP"], ["sendMaster", "MAS"], ["sendUltima", "ULT"]];
    const all = [];
    for (const [path, diff] of list) {
      status(`${diff} を取得中…（${all.length}件）`);
      const res = await fetch(BASE + "record/musicGenre/" + path, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: "genre=99&token=" + encodeURIComponent(t),
      });
      const html = await res.text();
      const got = parseMusicList(new DOMParser().parseFromString(html, "text/html"), diff);
      all.push(...got);
      await sleep(1000); // サーバーに負荷をかけないよう間隔をあける
    }
    return all;
  }

  // ------------------------------------------------------------ 送信
  async function send(records, src) {
    // 同じ曲・同じ難易度は最高スコアだけ残す
    const best = new Map();
    records.forEach((r) => { const k = r[0] + "|" + r[1]; if (!best.has(k) || best.get(k)[2] < r[2]) best.set(k, r); });
    records = Array.from(best.values());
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
  const onList = document.querySelectorAll(".musiclist_box").length > 0;

  const panel = document.createElement("div");
  panel.id = "csm-panel";
  panel.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:2147483647;background:#1d2230;color:#fff;" +
    "border-radius:12px;padding:12px;font:14px/1.5 sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.5);max-width:420px;margin:auto";
  const btn = (id, label, enabled = true) =>
    `<button id="${id}" ${enabled ? "" : "disabled"} style="display:block;width:100%;margin:6px 0;padding:10px;border:0;border-radius:8px;` +
    `font-size:14px;font-weight:bold;color:#fff;background:${enabled ? "#ff5a00" : "#555"}">${label}</button>`;
  panel.innerHTML =
    `<div style="font-weight:bold;margin-bottom:4px">スコア取込</div>` +
    btn("csm-log", "プレイ履歴（直近50件）から取得", onPlaylog) +
    (onPlaylog ? "" : `<div style="font-size:12px;opacity:.8">→ <a style="color:#8cf" href="${BASE}record/playlog">プレイ履歴ページを開く</a>（開いたらもう一度実行）</div>`) +
    btn("csm-page", "表示中の楽曲一覧から取得", onList) +
    btn("csm-all", "全難易度のハイスコアを取得（実験的）") +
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
    status(`${out.length} 件（WORLD'S END等 ${skipped} 件は対象外）`);
    await send(out, "playlog");
  });
  panel.querySelector("#csm-page").onclick = run(async () => {
    const out = parseMusicList(document, "");
    status(`${out.length} 件`);
    await send(out, "page");
  });
  panel.querySelector("#csm-all").onclick = run(async () => {
    const out = await fetchAll(status);
    if (!out.length) {
      status("0 件でした。CHUNITHM-NET の仕様が想定と違う可能性があります。プレイ履歴から取得をお使いください。");
      return;
    }
    status(`${out.length} 件取得`);
    await send(out, "all");
  });
})();
