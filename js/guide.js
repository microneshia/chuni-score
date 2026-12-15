import { BOOKMARK_NAME, PLAYLOG_URL, bookmarkletCode, copyText, detectDevice } from "./bookmarklet.js";

const $ = (s) => document.querySelector(s);
const code = bookmarkletCode();

$("#code").value = code;
$("#dragLink").href = code;
$("#playlogLink").href = PLAYLOG_URL;
document.querySelectorAll(".bmname").forEach((el) => (el.textContent = BOOKMARK_NAME));

$("#copyCode").addEventListener("click", async () => {
  const ok = await copyText(code);
  $("#copyMsg").hidden = !ok;
  if (!ok) {
    $("#code").closest("details").open = true;
    $("#code").select();
    toast("自動コピーできませんでした。表示されたコードを長押ししてコピーしてください");
  }
});

// 端末ごとの説明の切り替え（初期値は自動判定）
function setDevice(dev) {
  document.body.dataset.device = dev;
  document.querySelectorAll(".devtabs button").forEach((b) => b.classList.toggle("active", b.dataset.dev === dev));
}
document.querySelectorAll(".devtabs button").forEach((b) => b.addEventListener("click", () => setDevice(b.dataset.dev)));
setDevice(detectDevice());

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 4000);
}
