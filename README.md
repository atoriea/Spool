# Spool

[English](README.md) · [한국어](README.ko.md) · [日本語](README.ja.md)

Save YouTube videos and audio as MP4 or MP3 in Chrome. Spool downloads and converts files in the browser.

![Spool’s quality menu with the thumbnail for Sintel by the Blender Foundation](preview.png)

## Install on Windows

1. Run **Spool-Setup.exe** and click **Next** to prepare the files in `Documents\Spool\Extension`. [Latest release](https://github.com/atoriea/Spool/releases/latest)
2. Click **Open Chrome extensions**. In **Chrome 148 or later**, turn on **Developer mode**, then return to Setup and click **Next**.
3. Click **Load unpacked** in Chrome and select the folder shown in Setup. If Spool is already loaded from that folder, click **Reload** on its card. Open **Spool** from Chrome’s **Extensions** menu.

Chrome requires this registration once. The installer also has buttons to copy the folder path and reopen the extensions page.

### Install from ZIP

Download **Spool.zip** from the latest release and extract it. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the folder containing `manifest.json`.

## Update

With the Windows installer, use **Spool → Settings → Automatic updates**. It starts off on fresh installs. While enabled, Chrome runs the Spool updater on demand, about every six hours. Updates wait for Spool downloads to finish. Releases that change permissions require a manual update.

For ZIP installs, download the new ZIP from the link in Spool, extract it into the same extension folder, and reload Spool in `chrome://extensions/`.

## Save video or audio

1. Open a YouTube video or Short, then click **Spool** to open the side panel. You can also paste a link or use the link icon beside the video title to change the source.
2. Choose **MP4** for video or **MP3** for audio, then select the resolution or bitrate.
3. Click **Download**. Downloads continue with the panel closed. **History** shows completed and failed jobs and lets you retry. The folder icon opens the saved file’s location.

Files use the video title as the filename. By default, Spool saves them in the `Spool` subfolder of Chrome’s downloads folder. The sliders icon beside **History** opens **Download settings**, where you can use Chrome’s default folder or choose a location each time.

Spool follows Chrome’s display language and supports English, Korean, and Japanese.

## Development

Run `npm ci` and `npm run build`, then load the `extension` folder in Chrome. Run `npm test` to test the download engine.

To build the Windows installer, create `Spool.zip` containing the contents of `extension` and run `./scripts/build-windows-setup.ps1`.

[Third-party notices](extension/vendor/NOTICE.md)
