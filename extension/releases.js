const releases = "https://github.com/atoriea/Spool/releases";
const latestRelease = "https://api.github.com/repos/atoriea/Spool/releases/latest";
const refreshInterval = 6 * 60 * 60 * 1000;
const versionTag = /^v?(\d{1,5}(?:\.\d{1,5}){2,3})$/;

export function availableUpdate(currentVersion, releaseTag) {
  const current = typeof currentVersion === "string" && versionTag.exec(currentVersion);
  const latest = typeof releaseTag === "string" && versionTag.exec(releaseTag);
  if (!current || !latest) return null;
  const installed = current[1].split(".").map(Number);
  const published = latest[1].split(".").map(Number);
  for (let i = 0; i < 4; i++) {
    const difference = (published[i] ?? 0) - (installed[i] ?? 0);
    if (difference > 0) return { version: latest[1], url: releases + "/tag/" + releaseTag };
    if (difference < 0) return null;
  }
  return null;
}

export async function checkForUpdate() {
  const { version } = chrome.runtime.getManifest();
  const cache = await chrome.storage.local.get("releaseCheck").catch(() => ({}));
  const cached = cache.releaseCheck;
  if (cached?.checkedAt > Date.now() - refreshInterval) {
    return availableUpdate(version, cached.tag);
  }
  try {
    const response = await fetch(latestRelease, {
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return availableUpdate(version, cached?.tag);
    const { tag_name: tag } = await response.json();
    if (typeof tag !== "string" || !versionTag.test(tag)) return availableUpdate(version, cached?.tag);
    await chrome.storage.local.set({ releaseCheck: { tag, checkedAt: Date.now() } }).catch(() => {});
    return availableUpdate(version, tag);
  } catch {
    return availableUpdate(version, cached?.tag);
  }
}
