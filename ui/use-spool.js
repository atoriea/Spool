import { t } from "../extension/i18n.js";
import { useEffect, useRef, useState } from "react";
import { qualities, videoId } from "../extension/video.js";

const defaults = { format: "mp4", mp4: "1080", mp3: "192" };

export function elapsed(ms) {
  const tenths = Math.round(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = ((tenths % 600) / 10).toFixed(1);
  return minutes ? t("minutesSeconds", minutes, seconds) : t("seconds", seconds);
}

async function command(cmd, fields = {}) {
  const reply = await chrome.runtime.sendMessage({ to: "host", cmd, ...fields });
  if (!reply || reply.error) throw new Error(reply?.error || t("extensionUnavailable"));
  return reply;
}

export function useSpool() {
  const [preferences, setPreferences] = useState(defaults);
  const [ready, setReady] = useState(false);
  const [selected, setSelected] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [notice, setNotice] = useState(null);
  const [pending, setPending] = useState(false);
  const starting = useRef(false);
  const sourceTouched = useRef(false);
  const active = jobs.find(job => job.status === "active");

  useEffect(() => {
    let disposed = false;
    chrome.storage.local.get("preferences").then(({ preferences: stored }) => {
      if (!stored || disposed) return;
      const restored = { ...defaults };
      if (Object.hasOwn(qualities, stored.format)) restored.format = stored.format;
      for (const format of Object.keys(qualities)) {
        if (qualities[format].some(([value]) => value === stored[format])) restored[format] = stored[format];
      }
      setPreferences(restored);
    }).catch(() => {}).finally(() => { if (!disposed) setReady(true); });

    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      const id = videoId(tab?.url);
      if (!id || disposed || sourceTouched.current) return;
      setSelected({ videoId: id, title: tab.title?.replace(/\s*[-–]\s*YouTube\s*$/, "") || t("youtubeVideo") });
    }).catch(() => {});

    let following, port, reconnect;
    function connect() {
      port = chrome.runtime.connect({ name: "spool-popup" });
      port.onMessage.addListener(({ jobs: list }) => {
        if (disposed || !Array.isArray(list)) return;
        setJobs(list);
        const finished = following && list.find(job => job.id === following && job.status !== "active");
        if (finished) {
          const title = t({ done: "saveDone", error: "saveError", cancelled: "saveCancelled" }[finished.status]);
          const detail = finished.filename
            ? [finished.filename, Number.isFinite(finished.elapsedMs) && elapsed(finished.elapsedMs)].filter(Boolean).join(" · ")
            : finished.message;
          setNotice({ title, detail, error: finished.status === "error" });
        }
        following = list.find(job => job.status === "active")?.id;
      });
      port.onDisconnect.addListener(() => {
        if (!disposed) reconnect = setTimeout(connect, 500);
      });
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(reconnect);
      port.disconnect();
    };
  }, []);

  const selectedId = selected?.videoId;
  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    const endpoint = new URL("https://www.youtube.com/oembed");
    endpoint.searchParams.set("url", "https://www.youtube.com/watch?v=" + selectedId);
    endpoint.searchParams.set("format", "json");
    async function loadMetadata() {
      const response = await fetch(endpoint, {
        credentials: "omit",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4500)]),
      });
      if (!response.ok) return;
      const data = await response.json();
      if (!controller.signal.aborted) setSelected(current => current?.videoId === selectedId
        ? { ...current, title: data.title || current.title, channel: data.author_name }
        : current);
    }
    loadMetadata().catch(() => {});
    return () => controller.abort();
  }, [selectedId]);

  function choose(video) {
    sourceTouched.current = true;
    setSelected(current => current?.videoId === video.videoId ? current : video);
  }
  function remember(next) {
    setPreferences(next);
    chrome.storage.local.set({ preferences: next }).catch(() => {
      setNotice({ title: t("preferencesFailed"), detail: t("preferencesThisTime"), error: true });
    });
  }
  async function start(video, options = preferences) {
    if (!video || starting.current || active) return;
    starting.current = true;
    setPending(true);
    setNotice(null);
    try {
      await command("start", {
        videoId: video.videoId, title: video.title,
        format: options.format, quality: options[options.format],
      });
    } catch (error) {
      setNotice({ title: t("startFailed"), detail: error.message, error: true });
    } finally {
      starting.current = false;
      setPending(false);
    }
  }
  async function action(operation, title) {
    try { await operation(); }
    catch (error) { setNotice({ title, detail: error.message, error: true }); }
  }
  function retry(job) {
    const next = { videoId: job.videoId, title: job.title };
    const options = { ...preferences, format: job.format, [job.format]: job.quality };
    choose(next);
    setPreferences(options);
    start(next, options);
  }
  return {
    preferences, remember, ready, selected, choose, sourceTouched, jobs, active,
    start, retry, pending, notice, dismiss: () => setNotice(null),
    cancel: () => active && action(() => command("cancel", { id: active.id }), t("cancelFailed")),
    folder: () => action(() => command("folder"), t("folderFailed")),
    youtube: () => action(() => chrome.tabs.create({ url: "https://www.youtube.com/" }), t("youtubeFailed")),
  };
}
