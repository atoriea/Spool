import { t } from "./i18n.js";

export function videoId(value) {
  try {
    const url = new URL(value);
    if (
      !["https:", "http:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    )
      return null;
    const path = url.pathname;
    let id;
    if (url.hostname === "youtu.be") {
      id = /^\/([^/]+)\/?$/.exec(path)?.[1];
    } else if (
      [
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "music.youtube.com",
      ].includes(url.hostname)
    ) {
      id =
        path === "/watch"
          ? url.searchParams.get("v")
          : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(path)?.[1];
    }
    return /^[\w-]{11}$/.test(id ?? "") ? id : null;
  } catch {
    return null;
  }
}

export const qualities = {
  mp4: [
    ["1080", t("maxQuality", "1080")],
    ["720", t("maxQuality", "720")],
    ["480", t("maxQuality", "480")],
    ["best", t("bestQuality")],
  ],
  mp3: [
    ["192", "192 kbps"],
    ["320", "320 kbps"],
    ["128", "128 kbps"],
  ],
};

export function qualityLabel(format, quality) {
  if (format === "mp3") return quality + " kbps";
  return quality === "best" ? t("bestQuality") : t("maxQuality", quality);
}
