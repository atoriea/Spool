# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Save YouTube videos and audio as MP4 or MP3 in Chrome. Spool downloads and converts files in the browser.

![Spool’s quality menu with the thumbnail for Sintel by the Blender Foundation](preview.png)

## Install

1. Download **Spool.zip** and extract it to a folder you plan to keep. [Latest release](https://github.com/atoriea/Spool/releases/latest)
2. In **Chrome 148 or later**, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Open **Spool** from Chrome’s **Extensions** menu. You can pin it to the toolbar for quick access.

## Update

When the side panel shows an update link, open it and download **Spool.zip** from GitHub. Extract the ZIP into the same extension folder and click the reload button on Spool’s card in `chrome://extensions`.

## Save video or audio

1. Open a YouTube video or Short, then click **Spool** to open the side panel. You can also paste a link or use the link icon beside the video title to change the source.
2. Choose **MP4** for video or **MP3** for audio, then select the resolution or bitrate.
3. Click **Download**. Downloads continue with the panel closed. **History** shows completed and failed jobs and lets you retry. The folder icon opens the saved file’s location.

Files use the video title as the filename. By default, Spool saves them in the `Spool` subfolder of Chrome’s downloads folder. The sliders icon beside **History** opens **Download settings**, where you can use Chrome’s default folder or choose a location each time.

Spool follows Chrome’s display language and supports English, Korean, and Japanese.

## Development

Run `npm ci` and `npm run build`, then load the `extension` folder in Chrome. Run `npm test` to test the download engine.

[Third-party notices](extension/vendor/NOTICE.md)
