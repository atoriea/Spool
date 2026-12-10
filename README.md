# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Save YouTube videos and audio as MP4 or MP3 in Chrome. Spool downloads and converts files in the browser.

![Spool download popup](preview.png)

## Install

1. Download and unzip **Spool.zip** from the [latest release](https://github.com/atoriea/Spool/releases/latest).
2. Open `chrome://extensions` in **Chrome 148 or later** and turn on **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`.

Open Spool on a YouTube video or paste a link. Select MP4 or MP3, choose a resolution or bitrate, and click **Download**. Downloads continue when you close the popup, and you can revisit them in **History**.

Spool follows Chrome’s display language and supports English, Korean, and Japanese.

## Development

Run `npm ci` and `npm run build`, then load the `extension` folder in Chrome. Run `npm test` to test the download engine.

[Third-party notices](extension/vendor/NOTICE.md)
