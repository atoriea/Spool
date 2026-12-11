const host = "io.github.atoriea.spool";
const regularCheck = "spool-update";
const deferredCheck = "spool-update-when-idle";

async function installation() {
  try {
    const { os } = await chrome.runtime.getPlatformInfo();
    if (os !== "win") return null;
    const response = await fetch(chrome.runtime.getURL("spool-managed.json"), { cache: "no-store" });
    if (!response.ok) return null;
    const { token, automaticUpdates = true } = await response.json();
    if (typeof token !== "string" || !/^[A-Za-z0-9+/]{32}$/.test(token)) return null;
    return { token, defaultEnabled: automaticUpdates === true };
  } catch {
    return null;
  }
}

export function watchManagedUpdates(run, isBusy) {
  let installed;
  let checking = false;
  async function state() {
    const managed = await (installed ??= installation());
    if (!managed) return { supported: false, enabled: false };
    const { automaticUpdates } = await chrome.storage.local.get("automaticUpdates");
    const enabled = typeof automaticUpdates === "boolean" ? automaticUpdates : managed.defaultEnabled;
    return { supported: true, enabled, token: managed.token };
  }

  async function syncAlarms(enabled) {
    if (!enabled) {
      await Promise.all([chrome.alarms.clear(regularCheck), chrome.alarms.clear(deferredCheck)]);
    } else if (!await chrome.alarms.get(regularCheck)) {
      await chrome.alarms.create(regularCheck, { delayInMinutes: 1, periodInMinutes: 360 });
    }
  }

  async function check() {
    if (checking) return;
    checking = true;
    try {
      await run(async () => {
        const { enabled, token } = await state();
        if (!enabled) {
          await syncAlarms(false);
          return;
        }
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
  const ensureAlarm = () => run(async () => syncAlarms((await state()).enabled)).catch(() => {});
  chrome.runtime.onStartup.addListener(ensureAlarm);
  chrome.runtime.onInstalled.addListener(ensureAlarm);

  return {
    async getSettings() {
      const { supported, enabled } = await state();
      return { supported, enabled };
    },
    async setEnabled(enabled) {
      const { supported } = await state();
      if (!supported || typeof enabled !== "boolean") return { supported, enabled: false };
      await chrome.storage.local.set({ automaticUpdates: enabled });
      await syncAlarms(enabled);
      return { supported, enabled };
    },
  };
}
