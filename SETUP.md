# CHUNITHM スコア管理サイト 導入手順書

所要時間：はじめての場合で 40〜60 分くらい。費用は 0 円（クレジットカード登録も不要）。
**作業は PC で行ってください**（スマホは最後の動作確認とブックマークレット登録だけ）。

---

## 0. 全体の流れ

| # | 作業 | 場所 |
|---|------|------|
| 1 | GitHub アカウントとリポジトリを用意 | github.com |
| 2 | Firebase プロジェクトを作成・設定 | console.firebase.google.com |
| 3 | 2 つのファイルを書き換え（config.js / firestore.rules） | 自分の PC |
| 4 | ファイルを GitHub にアップロード | github.com |
| 5 | GitHub Pages を有効化（サイト公開） | github.com |
| 6 | 楽曲データの自動取得を初回実行 | github.com |
| 7 | サイトを開いてログイン確認 | ブラウザ |
| 8 | Excel のスコアを移行 | サイト |
| 9 | ジャケット画像の確認 | サイト |
| 10 | ブックマークレットを登録（スマホ） | スマホ |
| 11 | 友人を追加 | Firebase / サイト |

### 用意するもの
- `chunithm-score-site.zip`（サイト一式）→ 解凍しておく
- `scores_import.json`（Excel からの移行データ）
- Google アカウント（Gmail）… Firebase とログインに使用
- 使う人全員の Gmail アドレス（自分と友人）
- テキストエディタ（Windows：メモ帳 / Mac：VS Code 推奨。テキストエディットは「標準テキスト」にして使う）

---

## 1. GitHub アカウントとリポジトリを用意する

1. https://github.com でアカウントを作成（持っていればログイン）。
   - **ユーザー名がサイトの URL になります**（例：ユーザー名 `taro` → `https://taro.github.io/...`）。
2. 右上の「＋」→「New repository」。
3. 次のように入力して「Create repository」。
   - Repository name：`chuni-score`（好きな名前で可。以下この名前で説明）
   - **Public** を選択（無料で GitHub Pages を使うには Public が必要）
   - 「Add a README file」などのチェックは**付けない**（空のリポジトリにする）

> この時点でサイトの URL は `https://＜ユーザー名＞.github.io/chuni-score/` に決まります。メモしておいてください。

⚠ リポジトリは公開されます。サイトのプログラムは誰でも見られますが、**スコアは Firebase 側に保存され、許可した人しか読めません**。
`scores_import.json` は**絶対にリポジトリに入れないでください**。

---

## 2. Firebase を設定する

Firebase コンソールは画面の配置や名称がときどき変わります。見つからないときは左メニューを探すか、上部の検索欄で「Authentication」「Firestore」と検索してください。

### 2-1. プロジェクトを作成
1. https://console.firebase.google.com を開き、Google アカウントでログイン。
2. 「プロジェクトを作成」（Create a project）。
3. プロジェクト名：`chuni-score` など → 続行。
4. Gemini や Google アナリティクスの有効化を聞かれたら**オフ**でかまいません → 「プロジェクトを作成」。
5. 料金プランは **Spark（無料）** のまま。アップグレードを勧められても不要です。

### 2-2. ウェブアプリを登録して設定値を取得
1. プロジェクトのトップ画面で「アプリを追加」→ ウェブのアイコン **`</>`** をクリック。
2. アプリのニックネーム：`chuni-score-web` など。
3. 「Firebase Hosting も設定する」は**チェックしない** → 「アプリを登録」。
4. 表示されたコードのうち、次の部分をメモ帳などにコピーして保存：
   ```js
   const firebaseConfig = {
     apiKey: "AIza....",
     authDomain: "chuni-score-xxxxx.firebaseapp.com",
     projectId: "chuni-score-xxxxx",
     storageBucket: "...",
     messagingSenderId: "...",
     appId: "1:...:web:..."
   };
   ```
   - 後からでも「⚙ プロジェクトの設定」→「全般」→「マイアプリ」で確認できます。
   - この値は公開されても問題ない種類のものです（データはルールで守ります）。
5. 「コンソールに進む」。

### 2-3. Google ログインを有効化
1. 左メニュー「構築」（Build）→「Authentication」→「始める」。
2. 「Sign-in method」タブ →「Google」を選択。
3. 「有効にする」をオン → 「プロジェクトのサポートメール」で自分の Gmail を選択 → 「保存」。

### 2-4. サイトのドメインを許可
1. Authentication の「設定」（Settings）タブ →「承認済みドメイン」（Authorized domains）。
2. 「ドメインの追加」→ **`＜ユーザー名＞.github.io`** を入力 → 追加。
   - ✅ 正しい例：`taro.github.io`
   - ❌ 間違い例：`https://taro.github.io/chuni-score/`（`https://` やリポジトリ名は付けない）

### 2-5. Firestore（データベース）を作成
1. 左メニュー「構築」→「Firestore Database」（新しい画面では「データベースとストレージ」→「Firestore」）。
2. 「データベースを作成」（または「データベースを追加」）。
3. 次のように選択：
   - エディション：**Standard エディション**
   - データベース ID：**`(default)` のまま変更しない**（変えるとサイトが接続できません）
   - ロケーション：**`asia-northeast1`（東京）**（後から変更できません）
   - セキュリティルール：**本番環境モード**（Production mode）
4. 「作成」。

ルールの設定は手順 3 のあとに行います（2-6）。

---

## 3. 2 つのファイルを書き換える（PC 上で）

解凍したフォルダの中のファイルを、テキストエディタで開いて編集します。

### 3-1. `js/config.js` に Firebase の設定値を入れる
ファイル先頭の `FIREBASE_CONFIG` の `{ ... }` の中を、2-2 でコピーした値に置き換えます。
（`storageBucket` などが増えても問題ありません。そのまま全部貼ってOK）

```js
export const FIREBASE_CONFIG = {
  apiKey: "AIza....",
  authDomain: "chuni-score-xxxxx.firebaseapp.com",
  projectId: "chuni-score-xxxxx",
  storageBucket: "chuni-score-xxxxx.firebasestorage.app",
  messagingSenderId: "123456789",
  appId: "1:123456789:web:abcdef",
};
```

⚠ 先頭の `export const FIREBASE_CONFIG =` は残し、`const firebaseConfig =` は貼らないでください。

### 3-2. `firestore.rules` に使う人の Gmail を書く
```
        && request.auth.token.email in [
          'you@gmail.com',
          'friend1@gmail.com'
        ];
```
の部分を、実際のアドレスに書き換えます。
- **すべて小文字**で書く（`Taro@Gmail.com` ではなく `taro@gmail.com`）
- 人数を増やすときは `'xxx@gmail.com',` の行を追加（最後の行の後ろにはカンマを付けない）

### 3-3. Firestore にルールを反映（2-6）
1. Firebase コンソール →「Firestore Database」→「ルール」タブ。
2. 表示されている内容を**全部消して**、書き換えた `firestore.rules` の中身を全部貼り付け。
3. 「公開」（Publish）。

---

## 4. ファイルを GitHub にアップロード

1. 手順 1 で作ったリポジトリのページを開く。
2. 「uploading an existing file」のリンク（または「Add file」→「Upload files」）をクリック。
3. **解凍したフォルダの「中身」**をすべてドラッグ＆ドロップ。
   - `index.html` がリポジトリの一番上に来るようにする（フォルダごと入れて `chuni-score-site/index.html` のようにならないよう注意）
   - アップロードするもの：`index.html` `guide.html` `bm.js` `firestore.rules` `README.md` `SETUP.md` `css/` `js/` `data/` `.github/`
4. 画面下の「Commit changes」をクリック。

### ⚠ `.github` フォルダがアップロードされないことがあります
名前が `.` で始まるフォルダは、Mac では非表示になっていたり、ドラッグで無視されたりします。
アップロード後、リポジトリに `.github/workflows/update-songs.yml` があるか確認してください。**無い場合**は：

1. 「Add file」→「Create new file」。
2. ファイル名の欄に `.github/workflows/update-songs.yml` と入力（`/` を打つと自動でフォルダになります）。
3. 本文に、PC の `update-songs.yml` の中身を全部コピーして貼り付け。
4. 「Commit changes」。

（Mac の Finder で隠しファイルを表示するには `⌘ + Shift + .`）

---

## 5. GitHub Pages を有効化（サイト公開）

1. リポジトリの「Settings」→ 左メニュー「Pages」。
2. 「Build and deployment」の Source：**Deploy from a branch**。
3. Branch：**`main`** / フォルダ：**`/ (root)`** → 「Save」。
4. 1〜3 分待ってページを再読み込みすると、上部に
   `Your site is live at https://＜ユーザー名＞.github.io/chuni-score/` と表示されます。

---

## 6. 楽曲データの自動取得を初回実行

楽曲データ（譜面定数など）は 1 日 3 回（6:47・12:47・18:47 ごろ。数時間遅れることがあります）自動で更新されますが、最初の 1 回だけ手動で実行します。

1. リポジトリの「Actions」タブ。
   - 「I understand my workflows, go ahead and enable them」と出たらクリック。
2. 左の一覧から「update songs.json」を選択。
3. 右側の「Run workflow」→ Branch `main` のまま →「Run workflow」。
4. 1 分ほどで緑のチェック ✅ になれば成功。リポジトリに `data/songs.json` ができています。
   - その後サイトの再公開（pages-build-deployment）も自動で行われます。

### 赤い ✗ になった場合
エラー内容に `403` や `Permission denied` があるときは：
1. 「Settings」→「Actions」→「General」。
2. 一番下「Workflow permissions」で **Read and write permissions** を選択 →「Save」。
3. Actions に戻り、失敗した実行を開いて「Re-run jobs」。

---

## 7. サイトを開いてログイン確認

1. PC のブラウザで `https://＜ユーザー名＞.github.io/chuni-score/` を開く。
2. 「Google でログイン」→ 3-2 で許可した Gmail を選ぶ。
   - ポップアップがブロックされたら、アドレスバー右側の表示から「常に許可」。
3. タブ（枠・一覧・提案・比較・メニュー）が出れば成功。PC では上、スマホでは画面の下に出ます。
4. 「メニュー」→「設定」で**表示名**（友人に見える名前）を入力して保存。

うまくいかないときは、最後の「困ったとき」を参照してください。

---

## 8. Excel のスコアを移行する（PC で）

1. 「メニュー」→「取込・バックアップ」→「③ JSON ファイル」の「ファイルを選択」→ `scores_import.json` を選ぶ。
2. プレビューに「新規 337 件」のように表示されるので確認 →「保存」。
3. 「枠」タブにベスト枠・新曲枠がジャケット付きで表示されます。

📝 Excel と数値が少し違う場合があります。
- 楽曲データが最新版（songs.json）になったため、譜面定数が更新されていることがあります。
- 新曲枠には、現行バージョンの開始日以降に配信された曲が入ります（開始日は、曲ごとのバージョン名と配信日から自動で求めます）。バージョン名は毎日の自動更新で `songs.json` に書き足されるので、バージョンアップのときも設定の変更は要りません。うまく切り替わらない場合は `js/config.js` の `NEW_SONG_RULE` を `{ mode: "release", from: "YYYY-MM-DD" }`（その日以降に配信された曲を新曲枠に入れる）に変更できます。

---

## 9. ジャケット画像の確認

「枠」タブでジャケットが灰色のままの場合、画像 URL の形式が違っています。

1. PC の Chrome で https://chunisupport.net/songs を開く。
2. ジャケット画像を右クリック →「画像アドレスをコピー」。
3. 例えば `https://image.chunisupport.net/jackets/chunithm/b867b55593a36114.webp` のような形を確認。
4. GitHub で `js/config.js` を開き、右上の鉛筆アイコン（Edit）で `jacketUrl` の行を実際の形式に合わせて修正 →「Commit changes」。
5. 1〜2 分待ってサイトを再読み込み（反映まで最大 10 分ほどかかることがあります）。

---

## 10. ブックマークレットを登録する（スマホ）

1. スマホでサイトを開いてログイン（ホーム画面に追加しておくと便利です）。
2. 「メニュー」→「使い方」（ログイン前は右上の「？」）。
3. 「① コードをコピー」→「② 登録」の手順に従って登録（iPhone は Safari、Android は Chrome 推奨）。
4. そのページで登録したブックマークレットを実行して「✅ 正しく登録されています」と出れば完了。
   - **Android はアドレスバーに名前（チュウニ取込）を入力して候補から実行**。ブックマーク一覧からは動きません。
5. 遊んだあと：CHUNITHM-NET のプレイ履歴 → ブックマークレット実行 →「プレイ履歴から取得」→ サイトで「保存」。

---

## 11. 友人を追加する

1. 友人の Gmail アドレスを聞く。
2. Firebase コンソール →「Firestore Database」→「ルール」で、メールアドレスの一覧に追加 →「公開」。
   - 同じ変更を GitHub の `firestore.rules` にも反映しておくと管理が楽です（反映しなくても動作には影響しません）。
3. 友人にサイトの URL を送る。
4. 友人がやること：Google でログイン →「メニュー」→「設定」で表示名 → 手順 10 のブックマークレット登録 → 取込。
5. 画面上部のプルダウンで友人の枠・一覧が見られます。「比較」タブで勝敗比較。

※ 承認済みドメインの追加など、Firebase 側でそれ以外の作業は不要です。

---

## 12. 更新履歴を使う

スコアを保存するたびに、日時・伸びた点数・そのときのレートを Firestore の `users/{ユーザーID}/history` に残します。許可された人どうしで見られます。使うには、ルールに次の部分を足します。

1. Firebase コンソール →「Firestore Database」→「ルール」。
2. `match /users/{uid} { ... }` の閉じかっこ `}` のすぐ後ろ（「それ以外は全部拒否」の前）に、次を貼る。
   ```
   // 更新履歴。許可リストの人なら全員分を閲覧可、書き込みは自分の分だけ
   match /users/{uid}/history/{id} {
     allow read: if allowed();
     allow create, update: if allowed() && request.auth.uid == uid
       && request.resource.data.keys().hasOnly(['at', 'src', 'r', 'items'])
       && request.resource.data.at is number
       && request.resource.data.items is list;
   }
   ```
3. 「公開」。

ルールを足す前に保存した分は、その端末のブラウザの中にためておき、足したあとにサイトを開くと自動で送ります。履歴を書けなくても、スコアの保存には影響しません。

---

## 困ったとき

| 症状 | 原因と対処 |
|------|-----------|
| ログイン時に `auth/unauthorized-domain` | 2-4 の承認済みドメインが未追加・入力ミス。`＜ユーザー名＞.github.io` だけを追加 |
| ログイン後「このGoogleアカウントは許可されていません」 | 3-2 のメール一覧に無い／大文字が混ざっている／ルールを「公開」していない |
| ログイン画面から進まない・ポップアップが一瞬で閉じる | ポップアップブロックを解除。iPhone は「設定 → Safari → ポップアップブロック」を一時オフ |
| 「読み込みに失敗しました」 | `js/config.js` の貼り付けミス（カンマ・引用符の欠け）。または Firestore 未作成／データベース ID が `(default)` でない |
| 「songs.json を取得できませんでした」 | 手順 6 が未実行・失敗。Actions を確認 |
| サイトが 404 | 手順 5 の設定待ち（数分）。または `index.html` がフォルダの中に入ってしまっている |
| ファイルを直したのに変わらない | 反映まで最大 10 分。スマホはタブを閉じて開き直す／PC は `Ctrl+Shift+R`（Mac は `⌘+Shift+R`） |
| ジャケットが出ない | 手順 9 |
| ブックマークレットが動かない | 使い方ページの「困ったとき」参照（Android はアドレスバーから実行、URL が `javascript:` で始まるか確認） |
| 曲の詳細に「譜面はまだ見つかっていません」と出る | 新曲は、譜面保管所に載ってから次の朝の自動更新でリンクが付きます。すべての曲で出るときは、Actions の「Update sdvx.json」の記録を確認 |
| 楽曲データが古いまま | Actions の「update songs.json」が止まっている可能性。60 日間リポジトリに更新が無いと自動実行が止まるので、Actions で「Enable workflow」→ 手動実行 |
| Actions の「Check versions」だけが失敗する | 最新の曲にバージョン名が付いていません（楽曲データ自体は保存済み）。次の自動更新で直ることがあります。続く場合は、バージョン名の取得元 `original.json` の URL や形式が変わった可能性があるので、`js/config.js` の `NEW_SONG_RULE` を `{ mode: "release", from: "現行バージョンの開始日" }` に変更してください |

---

## 運用メモ
- **バックアップ**：ときどき「メニュー」→「取込・バックアップ」→「スコアをJSONで保存」。同じ画面の ③ で復元できます。
- **無料枠の確認**：Firebase コンソールの「使用量と請求」で確認できます（数人で使う程度ならまず超えません）。超えた場合も、Spark プランでは課金されずにその日の読み書きが止まるだけです。
- **使う人を外す**：`firestore.rules` のメール一覧から削除して「公開」。
- **サイトの更新**：GitHub 上でファイルを差し替えるだけ。ブックマークレットは登録し直さなくて大丈夫です。
