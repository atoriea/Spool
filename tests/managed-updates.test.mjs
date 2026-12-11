import assert from "node:assert/strict";
import test from "node:test";
import { watchManagedUpdates } from "../extension/managed-updates.js";

function chromeFixture(context, token) {
  const alarms = new Map();
  const events = {};
  const calls = [];
  const listener = name => ({ addListener(callback) { events[name] = callback; } });
  globalThis.chrome = {
    alarms: {
      onAlarm: listener("alarm"),
      get: async name => alarms.get(name),
      create: async (name, options) => alarms.set(name, options),
      clear: async name => alarms.delete(name),
    },
    runtime: {
      onStartup: listener("startup"),
      onInstalled: listener("installed"),
      getPlatformInfo: async () => ({ os: "win" }),
      getURL: path => "chrome-extension://spool/" + path,
      getManifest: () => ({ version: "3.7.0" }),
      sendNativeMessage: async (host, request) => {
        calls.push({ host, request });
        return { status: "updated" };
      },
      reload: () => calls.push("reload"),
    },
  };
  context.after(() => { delete globalThis.chrome; });
  context.mock.method(globalThis, "fetch", async () => ({
    ok: Boolean(token),
    json: async () => ({ token }),
  }));
  return { alarms, events, calls };
}

test("unmanaged Windows installs do not start the native updater", async (context) => {
  const { alarms, events, calls } = chromeFixture(context);
  watchManagedUpdates(assert.fail, () => false);
  await events.installed();
  await events.alarm({ name: "spool-update" });
  assert.equal(alarms.size, 0);
  assert.deepEqual(calls, []);
});

test("updates wait for active downloads and reload after a successful apply", async (context) => {
  const token = "a".repeat(32);
  const { alarms, events, calls } = chromeFixture(context, token);
  let busy = true;
  watchManagedUpdates(operation => operation(), () => busy);
  await events.installed();
  assert.equal(alarms.get("spool-update").periodInMinutes, 360);
  await events.alarm({ name: "spool-update" });
  assert.equal(alarms.get("spool-update-when-idle").delayInMinutes, 5);
  assert.deepEqual(calls, []);
  busy = false;
  await events.alarm({ name: "spool-update-when-idle" });
  assert.deepEqual(calls, [{
    host: "io.github.atoriea.spool",
    request: { command: "update", version: "3.7.0", token },
  }, "reload"]);
});
