import { t } from "./i18n.js";
import { qualities, videoId } from "./video.js";
import { tabSource } from "./source.js";
import { requestMediaPart } from "./tab-media.js";
import {
  mediaRequestKey,
  observedMedia,
  observedPoTokens,
} from "./media-observation.js";

const OFFSCREEN = chrome.runtime.getURL("media.html");
const popup = chrome.runtime.getURL("popup.html");
const clients = new Set();
let jobs = [];
let authorizedMedia;
let serial = chrome.storage.local.get("jobs").then((data) => {
  jobs = (data.jobs || []).map((job) =>
    job.needsSetup
      ? {
          ...job,
          needsSetup: false,
          message: t("legacyInterrupted"),
        }
      : job,
  );
});
const active = () => jobs.find((job) => job.status === "active");
function run(operation) {
  const result = serial.then(operation);
  serial = result.catch(() => {});
  return result;
}
function publicJobs() {
  return jobs.map(({ tabId, ...job }) => job);
}
async function publish() {
  await chrome.storage.local.set({ jobs });
  for (const client of clients) {
    try {
      client.postMessage({ jobs: publicJobs() });
    } catch {
      clients.delete(client);
    }
  }
}
async function finish(job, status, message = "") {
  if (authorizedMedia?.id === job.id) authorizedMedia = undefined;
  job.status = status;
  job.message = message;
  await publish();
  await chrome.action.setBadgeText({ text: "" });
  await chrome.alarms.clear("spool-watch");
  if (
    (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }))
      .length
  ) {
    await chrome.runtime
      .sendMessage({ to: "media", cmd: "release", id: job.id })
      .catch(() => {});
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}
async function checkDownload(job) {
  const [item] = await chrome.downloads.search({ id: job.downloadId });
  if (item?.state === "complete") {
    job.filename = item.filename.split(/[\\/]/).pop();
    const completedAt = Date.parse(item.endTime);
    job.elapsedMs = Math.max(
      0,
      (Number.isFinite(completedAt) ? completedAt : Date.now()) - job.created,
    );
    await finish(job, "done");
  } else if (!item || item.state === "interrupted") {
    await finish(
      job,
      "error",
      t("fileInterrupted"),
    );
  }
}
async function reconcile() {
  const job = active();
  if (!job) return;
  if (Number.isInteger(job.downloadId)) return checkDownload(job);
  const running =
    job.mode === "direct" &&
    (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] }))
      .length > 0;
  if (!running || Date.now() - (job.updated || job.created) > 150000) {
    await finish(
      job,
      "error",
      t("jobInterrupted"),
    );
  }
}
run(reconcile);
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "spool-popup" || port.sender.url !== popup) return;
  clients.add(port);
  port.onDisconnect.addListener(() => clients.delete(port));
  run(() => {
    if (clients.has(port)) port.postMessage({ jobs: publicJobs() });
  });
});
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "spool-watch") run(reconcile);
});
chrome.downloads.onChanged.addListener((delta) => {
  if (delta.state)
    run(async () => {
      const job = active();
      if (job?.downloadId === delta.id) await checkDownload(job);
    });
});

async function readTabSource(tabId, id) {
  const [entry] = await chrome.scripting.executeScript({
    target: { tabId },
    world: "MAIN",
    func: tabSource,
    args: [id],
  });
  return entry?.result;
}
async function readTemporarySource(id) {
  const tab = await chrome.tabs.create({
    url: "https://www.youtube.com/watch?v=" + id,
    active: false,
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        chrome.tabs.onUpdated.removeListener(loaded);
        reject(new Error(t("prepareTabFailed")));
      }, 20000);
      const loaded = (tabId, change) => {
        if (tabId !== tab.id || change.status !== "complete") return;
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(loaded);
        resolve();
      };
      chrome.tabs.onUpdated.addListener(loaded);
      chrome.tabs.get(tab.id).then((current) => {
        if (current.status === "complete") loaded(tab.id, current);
      }, (error) => {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(loaded);
        reject(error);
      });
    });
    const source = await readTabSource(tab.id, id);
    if (!source || source.unavailable) return source;
    return {
      candidates: source.candidates.filter((candidate) => {
        const sd = candidate.streamingData;
        return (
          sd?.hlsManifestUrl ||
          sd?.dashManifestUrl ||
          sd?.formats?.some((format) => format.url) ||
          sd?.adaptiveFormats?.some((format) => format.url)
        );
      }),
      client: source.client,
    };
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}
async function start(request) {
  if (active()) throw new Error(t("waitForJob"));
  const { videoId: id, format, quality } = request;
  if (
    !/^[\w-]{11}$/.test(id || "") ||
    !Object.hasOwn(qualities, format) ||
    !qualities[format].some(([key]) => quality === key)
  )
    throw new Error(t("checkOptions"));
  const job = {
    id: crypto.randomUUID(),
    videoId: id,
    format,
    quality,
    title: String(request.title || t("youtubeVideo")).slice(0, 240),
    created: Date.now(),
    status: "active",
    stage: "prepare",
    mode: "direct",
    percent: null,
  };
  jobs = [job, ...jobs].slice(0, 30);
  try {
    await chrome.alarms.create("spool-watch", { periodInMinutes: 0.5 });
    if (
      !(
        await chrome.runtime.getContexts({
          contextTypes: ["OFFSCREEN_DOCUMENT"],
        })
      ).length
    ) {
      await chrome.offscreen.createDocument({
        url: "media.html",
        reasons: ["BLOBS", "WORKERS"],
        justification: "Export video and audio tracks to local files.",
      });
    }
    await publish();
    const [tab] = await chrome.tabs.query({
      active: true,
      lastFocusedWindow: true,
    });
    let source;
    if (tab && !tab.pendingUrl && videoId(tab.url) === id) {
      job.tabId = tab.id;
      source = await readTabSource(tab.id, id).catch(() => null);
      if (source) {
        source.poTokens = observedPoTokens(tab.id);
        source.playerRequests = [
          ...new Set([
            ...observedMedia(tab.id),
            ...(source.playerRequests || []),
          ]),
        ];
        authorizedMedia = {
          id: job.id,
          urls: new Set(
            source.playerRequests.map(mediaRequestKey).filter(Boolean),
          ),
        };
      }
    }
    if (!source) source = await readTemporarySource(id).catch(() => null);
    if (source?.unavailable)
      throw new Error(t("restricted"));
    const reply = await chrome.runtime.sendMessage({
      to: "media",
      cmd: "start",
      job,
      source,
    });
    if (!reply?.accepted)
      throw new Error(reply?.error || t("engineFailed"));
    await chrome.action.setBadgeBackgroundColor({ color: "#c6420a" });
    await chrome.action.setBadgeText({ text: "↓" });
    return { id: job.id };
  } catch (error) {
    await finish(job, "error", error.message);
    throw error;
  }
}
function safeName(title) {
  return (
    title
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 110)
      .replace(/[. ]+$/, "") || "YouTube"
  );
}
async function handle(m, sender) {
  if (sender.url === popup) {
    if (m.cmd === "start") return start(m);
    if (m.cmd === "folder") {
      const last = jobs.find(
        (job) => job.status === "done" && Number.isInteger(job.downloadId),
      );
      if (
        last &&
        (await chrome.downloads.search({ id: last.downloadId }))[0]?.exists
      )
        chrome.downloads.show(last.downloadId);
      else chrome.downloads.showDefaultFolder();
      return {};
    }
    if (m.cmd === "cancel" && active()?.id === m.id) {
      const job = active();
      if (Number.isInteger(job.downloadId))
        await chrome.downloads.cancel(job.downloadId).catch(() => {});
      await finish(job, "cancelled", t("userCancelled"));
      return {};
    }
  }
  const job = active();
  if (!job || m.id !== job.id) return {};
  if (sender.url !== OFFSCREEN) return {};
  if (
    m.cmd === "progress" &&
    ["prepare", "transfer", "process"].includes(m.stage)
  ) {
    job.stage = m.stage;
    job.percent = Number.isFinite(m.percent)
      ? Math.max(0, Math.min(99, Math.round(m.percent)))
      : null;
    if (typeof m.title === "string" && m.title)
      job.title = m.title.slice(0, 240);
    job.updated = Date.now();
    await publish();
  } else if (m.cmd === "error") {
    await finish(
      job,
      "error",
      String(m.message || t("downloadFailed")).slice(0, 360),
    );
  } else if (
    m.cmd === "file" &&
    m.url?.startsWith("blob:chrome-extension://" + chrome.runtime.id + "/")
  ) {
    job.downloadId = await chrome.downloads.download({
      url: m.url,
      conflictAction: "uniquify",
      filename:
        "Spool/" + safeName(job.title) + " [" + job.videoId + "]." + job.format,
    });
    job.stage = "saving";
    await publish();
    await checkDownload(job);
  }
  return {};
}
async function fetchTabMedia(m) {
  const job = active();
  if (job?.id !== m.id || !Number.isInteger(job.tabId)) return {};
  if (
    typeof m.url !== "string" ||
    typeof m.body !== "string" ||
    m.body.length > 1024 * 1024
  )
    throw new Error(t("segmentInvalid"));
  const key = mediaRequestKey(m.url);
  const media = authorizedMedia;
  // Only the offscreen engine may continue from its last accepted UMP response.
  const continues = media?.lastResponse &&
    typeof m.previousMedia === "string" &&
    media.lastResponse === mediaRequestKey(m.previousMedia);
  if (!key || media?.id !== job.id || (!media.urls.has(key) && !continues))
    throw new Error(t("playerAddress"));
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: job.tabId },
    world: "MAIN",
    func: requestMediaPart,
    args: [job.videoId, m.url, m.body],
  });
  if (active()?.id !== m.id) return {};
  const result = frame?.result;
  if (result?.status === 200 && result.contentType === "application/vnd.yt-ump")
    media.lastResponse = key;
  return result?.error ? { ...result, error: t(result.error) } : result || {};
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.to !== "host" || sender.id !== chrome.runtime.id) return;
  if (m.cmd === "mediaPart" && sender.url === OFFSCREEN) {
    serial
      .then(() => fetchTabMedia(m))
      .then(reply, () =>
        reply({ error: t("segmentFetchFailed") }),
      );
    return true;
  }
  run(() => handle(m, sender)).then(reply, (error) =>
    reply({ error: error.message }),
  );
  return true;
});
