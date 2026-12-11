import { t } from "../extension/i18n.js";
import { useEffect, useRef, useState } from "react";
import { qualities, videoId } from "../extension/video.js";
import { defaultDownloadLocation, normalizeDownloadLocation } from "../extension/download-options.js";

const defaults = { format: "mp4", mp4: "1080", mp3: "192" };

export function elapsed(ms) {
  const tenths = Math.round(ms / 100);
  const minutes = Math.floor(tenths / 600);
  const seconds = ((tenths % 600) / 10).toFixed(1);
  return minutes ? t("minutesSeconds", minutes, seconds) : t("seconds", seconds);
}

async function command(cmd, fields = {}) {
  const reply = await chrome.runtime.sendMessage({ to: "host", cmd, ...fields })
    .catch(() => { throw new Error(t("hostConnectionFailed")); });
  if (!reply || reply.error) throw new Error(reply?.error || t("extensionUnavailable"));
  return reply;
}

export function useSpool() {
  const [preferences, setPreferences] = useState(defaults);
  const [downloadLocation, setDownloadLocation] = useState(defaultDownloadLocation);
  const [ready, setReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [selected, setSelected] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [notice, setNotice] = useState(null);
  const [pending, setPending] = useState(false);
  const starting = useRef(false);
  const sourceTouched = useRef(false);
  const noticeScope = useRef({ view: "download" });
  const active = jobs.find(job => job.status === "active");

  function changeNoticeScope(view = noticeScope.current.view) {
    noticeScope.current = { view };
    setNotice(null);
  }

  useEffect(() => {
    let disposed = false;
    chrome.storage.local.get(["preferences", "downloadLocation"]).then(stored => {
      if (disposed) return;
      setDownloadLocation(normalizeDownloadLocation(stored.downloadLocation));
      if (!stored.preferences) return;
      const restored = { ...defaults };
      if (Object.hasOwn(qualities, stored.preferences.format)) restored.format = stored.preferences.format;
      for (const format of Object.keys(qualities)) {
        if (qualities[format].some(([value]) => value === stored.preferences[format])) restored[format] = stored.preferences[format];
      }
      setPreferences(restored);
    }).catch(() => {}).finally(() => { if (!disposed) setReady(true); });

    let windowId, revision = 0, lastTab;
    function syncSource(tab) {
      if (disposed) return;
      if (lastTab && (lastTab.id !== tab?.id || lastTab.url !== tab?.url)) changeNoticeScope();
      lastTab = { id: tab?.id, url: tab?.url };
      if (sourceTouched.current) return;
      const id = videoId(tab?.url);
      const title = tab?.title?.replace(/\s*[-–]\s*YouTube\s*$/, "");
      setSelected(previous => {
        if (!id) return null;
        if (previous?.videoId === id && (previous.channel || !title || title === previous.title)) return previous;
        return { videoId: id, title: title || t("youtubeVideo") };
      });
    }
    async function readActiveTab() {
      const request = ++revision;
      const [tab] = await chrome.tabs.query({ active: true, windowId });
      if (request === revision) syncSource(tab);
    }
    function activated(info) {
      if (info.windowId === windowId) readActiveTab().catch(() => {});
    }
    function updated(_id, changes, tab) {
      if (tab.windowId === windowId && tab.active && (changes.status === "complete" || "url" in changes || "title" in changes)) {
        ++revision;
        syncSource(tab);
      }
    }
    chrome.windows.getCurrent().then(win => {
      if (disposed) return;
      windowId = win.id;
      chrome.tabs.onActivated.addListener(activated);
      chrome.tabs.onUpdated.addListener(updated);
      return readActiveTab();
    }).catch(() => {});

    let following, followingScope, port, reconnect;
    function connect() {
      port = chrome.runtime.connect({ name: "spool-popup" });
      port.onMessage.addListener(({ jobs: list }) => {
        if (disposed || !Array.isArray(list)) return;
        setConnected(true);
        setJobs(list);
        const finished = following && list.find(job => job.id === following && job.status !== "active");
        if (finished && followingScope === noticeScope.current && followingScope.view === "download") {
          const title = t({ done: "saveDone", error: "saveError", cancelled: "saveCancelled" }[finished.status]);
          const detail = finished.filename
            ? [finished.filename, Number.isFinite(finished.elapsedMs) && elapsed(finished.elapsedMs)].filter(Boolean).join(" · ")
            : finished.message;
          setNotice({ title, detail, error: finished.status === "error" });
        }
        const next = list.find(job => job.status === "active")?.id;
        if (next !== following) followingScope = noticeScope.current;
        following = next;
      });
      port.onDisconnect.addListener(() => {
        if (disposed) return;
        setConnected(false);
        reconnect = setTimeout(connect, 500);
      });
    }
    connect();
    return () => {
      disposed = true;
      chrome.tabs.onActivated.removeListener(activated);
      chrome.tabs.onUpdated.removeListener(updated);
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
    const scope = noticeScope.current;
    setPreferences(next);
    chrome.storage.local.set({ preferences: next }).catch(() => {
      if (scope === noticeScope.current)
        setNotice({ title: t("preferencesFailed"), detail: t("preferencesThisTime"), error: true });
    });
  }
  function rememberLocation(value) {
    const scope = noticeScope.current;
    setDownloadLocation(value);
    chrome.storage.local.set({ downloadLocation: value }).catch(() => {
      if (scope === noticeScope.current) setNotice({ title: t("preferencesFailed"), error: true });
    });
  }
  async function start(video, options = preferences) {
    if (!video || !connected || starting.current || active) return;
    const scope = noticeScope.current;
    starting.current = true;
    setPending(true);
    setNotice(null);
    try {
      await command("start", {
        videoId: video.videoId, title: video.title,
        format: options.format, quality: options[options.format],
        downloadLocation,
      });
    } catch (error) {
      if (scope === noticeScope.current)
        setNotice({ title: t("startFailed"), detail: error.message, error: true });
    } finally {
      starting.current = false;
      setPending(false);
    }
  }
  async function action(operation, title) {
    const scope = noticeScope.current;
    try { await operation(); }
    catch (error) {
      if (scope === noticeScope.current) setNotice({ title, detail: error.message, error: true });
    }
  }
  function retry(job) {
    const next = { videoId: job.videoId, title: job.title };
    const options = { ...preferences, format: job.format, [job.format]: job.quality };
    choose(next);
    setPreferences(options);
    start(next, options);
  }
  return {
    preferences, remember, downloadLocation, rememberLocation, ready, connected, selected, choose, sourceTouched, jobs, active,
    start, retry, pending, notice, changeNoticeScope, dismiss: () => setNotice(null),
    cancel: () => active && action(() => command("cancel", { id: active.id }), t("cancelFailed")),
    folder: () => action(() => command("folder"), t("folderFailed")),
  };
}
