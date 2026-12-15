// ブックマークレット関連の共通処理（guide.html と app.js の両方で使う）
export const BOOKMARK_NAME = "チュウニ取込";
export const PLAYLOG_URL = "https://new.chunithm-net.com/chuni-mobile/html/mobile/record/playlog";

// サイトの URL（…/リポジトリ名/）。index.html でも guide.html でも同じ値になる
export const siteBase = () => location.origin + location.pathname.replace(/[^/]*$/, "");

// bm.js を読み込むだけの短いローダー。bm.js を更新しても登録し直す必要はない
export const bookmarkletCode = () =>
  `javascript:(function(d,s){s=d.createElement('script');s.src='${siteBase()}bm.js?'+Date.now();d.body.appendChild(s)})(document)`;

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 古いブラウザや権限がない場合の予備手段
    const ta = Object.assign(document.createElement("textarea"), { value: text, readOnly: true });
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { /* noop */ }
    ta.remove();
    return ok;
  }
}

export function detectDevice() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "pc";
}
