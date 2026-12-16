// ブックマークレットの「ランキングから取得」で、未登録／登録済みに絞るときに開かれるページ。
// ログイン中のユーザーが登録済みの譜面を「公式の曲番号|難易度」の一覧にして、開いた CHUNITHM-NET の画面へ渡す。
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDocFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { FIREBASE_CONFIG } from "./config.js";
import { loadSongs } from "./songs.js";

const CHUNITHM_NET = "https://new.chunithm-net.com";
const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app);
const msg = document.getElementById("msg");
const loginBtn = document.getElementById("login");
const say = (t) => { msg.textContent = t; };

function reply(data) {
  if (!window.opener) {
    say("このページは、CHUNITHM-NET でブックマークレットから開いたときに使います。");
    return false;
  }
  window.opener.postMessage(data, CHUNITHM_NET);
  return true;
}

loginBtn.addEventListener("click", async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { say("ログインできませんでした: " + e.message); }
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    say("登録状況を確認するには、ログインしてください。");
    loginBtn.hidden = false;
    return;
  }
  loginBtn.hidden = true;
  say("登録状況を確認しています…");
  try {
    const [songs, snap] = await Promise.all([loadSongs(), getDocFromServer(doc(db, "users", user.uid))]);
    const scores = snap.exists() ? snap.data().scores ?? {} : {};
    const keys = [];
    for (const key of Object.keys(scores)) {
      const [id, diff] = key.split("|");
      const idx = songs.byId.get(id)?.official_idx;
      if (idx) keys.push(`${idx}|${diff}`);
    }
    if (reply({ type: "csm-registered", keys })) {
      say(`登録済みの ${keys.length} 譜面を CHUNITHM-NET に渡しました。このウィンドウは閉じます。`);
      setTimeout(() => window.close(), 1000);
    }
  } catch (e) {
    const text = e.code === "permission-denied" ? `${user.email} は許可されていません。` : "読み込みに失敗しました: " + e.message;
    say(text);
    reply({ type: "csm-error", message: text });
  }
});
