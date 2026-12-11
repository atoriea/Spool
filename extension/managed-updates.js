const host = "io.github.atoriea.spool";
const regularCheck = "spool-update";
const deferredCheck = "spool-update-when-idle";

async function updateToken() {
  const { os } = await chrome.runtime.getPlatformInfo();
  if (os !== "win") return null;
  try {
    const response = await fetch(chrome.runtime.getURL("spool-managed.json"), { cache: "no-store" });
    if (!response.ok) return null;
    const { token } = await response.json();
    return typeof token === "string" && /^[A-Za-z0-9+/]{32}$/.test(token) ? token : null;
  } catch {
    return null;
  }
}

export function watchManagedUpdates(run, isBusy) {
  let checking = false;
  async function schedule() {
    if (!await updateToken()) return;
    if (!await chrome.alarms.get(regularCheck)) {
      await chrome.alarms.create(regularCheck, { delayInMinutes: 1, periodInMinutes: 360 });
    }
  }

  async function check() {
    if (checking) return;
    checking = true;
    try {
      const token = await updateToken();
      if (!token) {
        await chrome.alarms.clear(regularCheck);
        await chrome.alarms.clear(deferredCheck);
        return;
      }
      await run(async () => {
        if (isBusy()) {
          await chrome.alarms.create(deferredCheck, { delayInMinutes: 5 });
          return;
        }
        const { version } = chrome.runtime.getManifest();
        const reply = await chrome.runtime.sendNativeMessage(host, { command: "update", version, token });
        if (reply?.status === "updated") chrome.runtime.reload();
      });
    } finally { checking = false; }
  }

  chrome.alarms.onAlarm.addListener(({ name }) => {
    if (name === regularCheck || name === deferredCheck) return check().catch(() => {});
  });
  const ensureAlarm = () => schedule().catch(() => {});
  chrome.runtime.onStartup.addListener(ensureAlarm);
  chrome.runtime.onInstalled.addListener(ensureAlarm);
}
