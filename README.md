# Zip-up Print Namecard (beta)

名刺サイズの 3D プリント用モデルをブラウザで生成するツールです。
名刺を中央で 2 パーツ（A / B）に分け、ボール＆ソケット式のジッパー（Zip-up）でかみ合わせます。
1 層目（印刷時の底面 = 名刺の表）に別の色で文字を入れることもできます。

**▶ ここから使えます: https://yamataku3.me/Zip-up_namecard_beta/**

## 機能

- 名刺サイズ（日本標準 91 × 55 / ISO / US / カスタム）、板の厚み、角の丸み
- 中央のジッパー: 歯の高さ・長さ・すき間、かみ合い幅、ボール半径・突出量、ソケット余裕など
  - 両端の歯の長さを調整して、辺の端から端まで歯を並べる
  - 閉じた状態で A と B が干渉しないか自動チェック
- 印字: 複数の文字を追加し、X / Y 座標で配置（位置に応じて A / B の重なる方に入る）
  - PC に入っているフォント（日本語含む）が使える
  - 底面に入れるので左右反転して配置（裏返すと正しく読める）
- 書き出し
  - **3MF（2 色）**: パーツごとに「ベース」「文字」を別パーツとして出力（Bambu Studio / Orca 向けにフィラメント番号も指定）
  - **STL（単色）**

## 使い方

ブラウザで https://yamataku3.me/Zip-up_namecard_beta/ を開けばそのまま使えます。

手元で動かす場合も、ビルドは不要です。ローカルサーバーで開きます。

```
python -m http.server 8765
```

ブラウザで http://localhost:8765 を開きます。
（`index.html` をダブルクリックで開くと、ES モジュールや WebAssembly の読み込みがブロックされて動きません）

three.js と manifold-3d を CDN から読み込むため、インターネット接続が必要です。

## ファイル構成

| ファイル | 内容 |
|---|---|
| `index.html` | 画面、3D プレビュー（three.js）、書き出し |
| `zipper.js` | 名刺とジッパーの形状生成（manifold-3d でブーリアン演算） |
| `text.js` | 文字を canvas に描いて輪郭ポリゴンに変換 |
| `export3mf.js` | 2 色 3MF の書き出し |

## 使用ライブラリ

- [three.js](https://threejs.org/) — 3D プレビュー、STL 書き出し
- [manifold-3d](https://github.com/elalish/manifold) — ブーリアン演算
- [fflate](https://github.com/101arrowz/fflate) — 3MF（zip）の作成
