# CHUNITHM スコア管理（GitHub Pages + Firebase）

## 構成
| ファイル | 役割 |
|---|---|
| index.html / css / js/app.js | 画面（枠・曲・提案・比較・メニュー）。更新履歴・取込・設定はメニューの中。画面を増やすときもメニューに足す |
| js/rating.js | レート計算（Excel の数式を移植。既存 337 件で一致確認済み） |
| js/songs.js | 楽曲マスタ読込・曲名照合・検索 |
| js/suggest.js | 「提案」の計算（目標スコアで合計レートが上がる譜面を探す） |
| js/filter.js | 譜面の絞り込み（「曲」の画面で使用） |
| js/config.js | **要編集**：Firebase 設定、ジャケットURL、新曲判定 |
| SETUP.md | **導入手順書（まずこれを読む）** |
| bm.js | ブックマークレット本体（CHUNITHM-NET 上で実行） |
| guide.html / js/guide.js | 使い方ページ（ブックマークレットのコピー・端末別の登録手順・困ったとき） |
| js/bookmarklet.js | ブックマークレットのコード生成・コピー処理（共通） |
| firestore.rules | **要編集**：Firestore セキュリティルール（許可するメールアドレス） |
| .github/workflows/update-songs.yml | 1日3回、songs.json にバージョン名を書き足して data/ に保存。朝の回だけ sdvx.json も作り直す |
| .github/scripts/update-sdvx.mjs | 譜面保管所（sdvx.in）の曲番号との対応表 data/sdvx.json を作る（曲の詳細の「譜面」のリンクに使う） |

## セットアップ
### 1. Firebase（無料の Spark プラン）
1. https://console.firebase.google.com でプロジェクト作成（Google アナリティクスは不要）
2. 「ウェブアプリを追加」→ 表示された `firebaseConfig` の値を `js/config.js` に貼る
3. Authentication → Sign-in method → **Google を有効化**
4. Authentication → 設定 → 承認済みドメイン → **`<GitHubユーザー名>.github.io` を追加**
5. Firestore Database → データベースを作成（本番モード / ロケーション `asia-northeast1`）
6. Firestore → ルール → `firestore.rules` の内容を貼り、**メールアドレスを自分と友人のものに書き換えて公開**

### 2. GitHub
1. 公開リポジトリを作成し、このフォルダの中身を全部アップロード
2. Settings → Pages → Source: Deploy from a branch / `main` / `/(root)`
3. Actions タブ → 「update songs.json」→ **Run workflow**（初回だけ手動。以後毎日自動）
   - 失敗する場合：Settings → Actions → General → Workflow permissions を「Read and write」に
4. `https://<ユーザー名>.github.io/<リポジトリ名>/` を開いて Google ログイン

### 3. Excel からの移行
メニュー → 取込・バックアップ → ③ で `scores_import.json` を選択 → 保存。
※ このファイルは**リポジトリに入れない**こと（公開リポジトリなので誰でも見られる）。

### 4. ジャケット画像の確認
chunisupport.net/songs のジャケットを長押し（右クリック）→ 画像アドレスをコピーし、
`js/config.js` の `jacketUrl` と形式が違えばその 1 行を修正。

### 5. 友人を追加
1. `firestore.rules` の許可リストに友人の Gmail を追加して公開
2. 友人にURLを送る → ログイン → メニューの設定で表示名を変更 → 取込
3. ヘッダーのプルダウンで友人の枠・曲・提案を閲覧、「比較」タブで勝敗比較

## スコアの取り込み方法
- **ブックマークレット（スマホ可）**：`guide.html`（ヘッダーの「？」から開ける）でコピー・登録 → CHUNITHM-NET のプレイ履歴で実行
  - 使い方ページ上で実行すると「✅ 正しく登録されています」と出るので、登録できたか確認できます
  - 「プレイ履歴（直近50件）」：PC拡張機能と同じ抽出ロジック
  - 「全難易度のハイスコア」「表示中の楽曲一覧」：**実験的（実機未検証）**。0件なら CHUNITHM-NET の HTML が想定と違うので要修正
- **貼り付け**：PC拡張機能のコピー結果（曲名⇥難易度⇥スコア）をそのまま貼れる
- **JSON**：Excel 移行用 / バックアップ復元用

スコアは「既存より高いときだけ」更新されます（手動編集は任意の値で上書き可）。

## 無料枠の目安（Spark）
読み取り 5万回/日・書き込み 2万回/日・容量 1GiB。
1人 = 1ドキュメントなので、ページを開く1回あたりの読み取りは「ユーザー数」回だけです。
更新履歴は、スコアを保存するたびに書き込み1回、履歴の画面を開くたびに最大20回の読み取りです。
