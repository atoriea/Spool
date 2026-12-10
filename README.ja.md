# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Chrome で YouTube の動画や音声を MP4 または MP3 で保存します。ダウンロードと変換はブラウザ内で行われます。

## インストール

1. [最新リリース](https://github.com/atoriea/Spool/releases/latest)から **Spool.zip** をダウンロードして展開します。
2. **Chrome 148 以降**で `chrome://extensions` を開き、**デベロッパー モード**をオンにします。
3. **パッケージ化されていない拡張機能を読み込む**を選び、`manifest.json` が入っているフォルダーを指定します。

YouTube の動画ページで Spool を開くか、動画のリンクを貼り付けます。MP4 または MP3 と画質や音質を選び、**ダウンロード**を押します。ポップアップを閉じてもダウンロードは続きます。進捗は**保存履歴**で確認できます。

Spool は Chrome の表示言語に応じて英語、韓国語、日本語で表示されます。

## 開発

`npm ci` と `npm run build` を実行し、Chrome で `extension` フォルダーを読み込みます。ダウンロードエンジンのテストには `npm test` を使います。

[サードパーティーのライセンスと通知](extension/vendor/NOTICE.md)
