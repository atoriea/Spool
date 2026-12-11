import { locale, t } from "./i18n.js";
import { qualities, videoId } from "./video.js";
import { tabSource } from "./source.js";
import { requestMediaPart } from "./tab-media.js";
import { hasMediaDocument, prepareMediaDocument } from "./media-connection.js";
import { downloadOptions, normalizeDownloadLocation } from "./download-options.js";
import { watchManagedUpdates } from "./managed-updates.js";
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
const loadedJobs = chrome.storage.local.get("jobs").then((data) => {
  const stored = Array.isArray(data.jobs) ? data.jobs : [];
  jobs = stored.filter((job) => job && typeof job.id === "string").map((job) =>
    job.needsSetup
      ? {
          ...job,
          needsSetup: false,
          message: t("legacyInterrupted"),
        }
      : job,
  );
});
let serial = loadedJobs;
const active = () => jobs.find((job) => job.status === "active");
function run(operation) {
  const result = serial.then(operation);
  serial = result.catch(() => {});
  return result;
}
const managedUpdates = watchManagedUpdates(run, () => Boolean(active()));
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
  if (await hasMediaDocument()) {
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
  const running = job.mode === "direct" && await hasMediaDocument();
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
  // Send the snapshot as soon as history is loaded, even during download preparation.
  loadedJobs.then(() => {
    if (clients.has(port)) port.postMessage({ jobs: publicJobs() });
  }).catch(() => {
    if (clients.delete(port)) port.disconnect();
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
    downloadLocation: normalizeDownloadLocation(request.downloadLocation),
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
    if (!await prepareMediaDocument().catch(() => false))
      throw new Error(t("engineConnectionFailed"));
    const reply = await chrome.runtime.sendMessage({
      to: "media",
      cmd: "start",
      job,
      source,
      locale,
    }).catch(() => { throw new Error(t("engineConnectionFailed")); });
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
async function saveFile(job, url) {
  let downloadId;
  try {
    downloadId = await chrome.downloads.download(downloadOptions(job, url));
  } catch (error) {
    await run(() => active()?.id === job.id && finish(job, "error", error.message));
    return;
  }
  await run(async () => {
    if (active()?.id !== job.id) {
      await chrome.downloads.cancel(downloadId).catch(() => {});
      return;
    }
    job.downloadId = downloadId;
    await publish();
    await checkDownload(job);
  });
}
async function handle(m, sender) {
  if (sender.url === popup) {
    if (m.cmd === "updateSettings") return managedUpdates.getSettings();
    if (m.cmd === "setAutomaticUpdates" && typeof m.enabled === "boolean") {
      return managedUpdates.setEnabled(m.enabled);
    }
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
    if (job.stage !== "saving") {
      job.stage = m.stage;
      job.percent = Number.isFinite(m.percent)
        ? Math.max(0, Math.min(99, Math.round(m.percent)))
        : null;
      if (typeof m.title === "string" && m.title)
        job.title = m.title.slice(0, 240);
    }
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
    job.stage !== "saving" &&
    m.url?.startsWith("blob:chrome-extension://" + chrome.runtime.id + "/")
  ) {
    job.stage = "saving";
    job.percent = null;
    job.updated = Date.now();
    await publish();
    return { file: { job, url: m.url } };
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
  run(() => handle(m, sender)).then(async (result) => {
    if (!result.file) return result;
    // Keep the media document waiting for Chrome while the file chooser is open.
    // Run outside the job queue so its heartbeat and cancel messages can still be handled.
    await saveFile(result.file.job, result.file.url);
    return {};
  }).then(reply, (error) => reply({ error: error.message }));
  return true;
});

chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
