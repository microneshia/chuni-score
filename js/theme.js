// ライト／ダーク テーマの切り替え（<head> で通常の script として読み込む。描画前に適用してちらつきを防ぐ）
(function () {
  "use strict";
  var KEY = "chuni-score-theme";
  var root = document.documentElement;
  var COLORS = { light: "#f5f4f0", dark: "#131417" };

  function saved() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function preferred() {
    var s = saved();
    if (s === "light" || s === "dark") return s;
    return window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function apply(theme) {
    root.dataset.theme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", COLORS[theme]);
    var btn = document.getElementById("themeBtn");
    if (btn) {
      var label = theme === "dark" ? "ライトテーマに切り替え" : "ダークテーマに切り替え";
      btn.setAttribute("aria-label", label);
      btn.title = label;
    }
  }

  apply(preferred());

  // 端末の設定が変わったら追従（手動で選んでいない場合のみ）
  if (window.matchMedia) {
    var mq = matchMedia("(prefers-color-scheme: dark)");
    var onChange = function () { if (!saved()) apply(preferred()); };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
  }

  document.addEventListener("DOMContentLoaded", function () {
    apply(root.dataset.theme);
    var btn = document.getElementById("themeBtn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = root.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(KEY, next); } catch (e) { /* 保存できなくても切り替えは行う */ }
      apply(next);
    });
  });
})();
