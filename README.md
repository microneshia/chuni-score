# CHUNITHM スコア管理

CHUNITHM のスコアを記録して、レートの内訳や、次に狙う曲を見るためのサイトです。友人どうしの少人数で使うために、個人が作った非公式のものです。

https://microneshia.github.io/chuni-score/

ログインできるのは、許可した人だけです。スコアはこのリポジトリではなく Firebase に保存しています。

## できること

- ベスト枠・新曲枠とレートの表示
- 曲の検索と絞り込み、曲ごとの詳細
- 目標スコアでレートが上がる曲の提案
- 友人とのスコアの比較
- ブックマークレットを使った、CHUNITHM-NET からのスコアの取り込み（[使い方](https://microneshia.github.io/chuni-score/guide.html)）

## 主なファイル

| 場所 | 中身 |
|---|---|
| `index.html`・`js/app.js` | サイトの画面 |
| `guide.html` | 使い方のページ |
| `bm.js` | スコアを取り込むブックマークレットの本体 |
| `js/rating.js`・`js/suggest.js` | レートと提案の計算 |
| `js/config.js` | 設定 |
| `data/` | 楽曲データ。GitHub Actions が毎日自動で更新する |

## データの取得元

- 楽曲データ・ジャケット画像：[chunisupport.net](https://chunisupport.net/)
- 譜面へのリンク：[譜面保管所（sdvx.in）](https://sdvx.in/chunithm.html)
