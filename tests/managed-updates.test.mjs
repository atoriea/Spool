import assert from "node:assert/strict";
import test from "node:test";
import { watchManagedUpdates } from "../extension/managed-updates.js";

function chromeFixture(context, installation, preference) {
  const alarms = new Map();
  const events = {};
  const calls = [];
  const storage = { automaticUpdates: preference };
  const listener = name => ({ addListener(callback) { events[name] = callback; } });
  globalThis.chrome = {
    alarms: {
      onAlarm: listener("alarm"),
      get: async name => alarms.get(name),
      create: async (name, options) => alarms.set(name, options),
      clear: async name => alarms.delete(name),
    },
    storage: {
      local: {
        get: async key => ({ [key]: storage[key] }),
        set: async fields => Object.assign(storage, fields),
      },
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
    ok: Boolean(installation),
    json: async () => installation,
  }));
  return { alarms, events, calls, storage };
}

test("unmanaged Windows installs do not start the native updater", async (context) => {
  const { alarms, events, calls } = chromeFixture(context);
  const updates = watchManagedUpdates(operation => operation(), () => false);
  await events.installed();
  await events.alarm({ name: "spool-update" });
  assert.deepEqual(await updates.getSettings(), { supported: false, enabled: false });
  assert.deepEqual(await updates.setEnabled(true), { supported: false, enabled: false });
  assert.equal(alarms.size, 0);
  assert.deepEqual(calls, []);
});

test("updates wait for active downloads and reload after a successful apply", async (context) => {
  const token = "a".repeat(32);
  const { alarms, events, calls } = chromeFixture(context, { token });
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

test("fresh Windows installs start off and clearing the setting disarms pending checks", async context => {
  const { alarms, events, calls, storage } = chromeFixture(context, {
    token: "a".repeat(32),
    automaticUpdates: false,
  });
  let busy = true;
  const updates = watchManagedUpdates(operation => operation(), () => busy);
  await events.installed();
  assert.deepEqual(await updates.getSettings(), { supported: true, enabled: false });
  assert.equal(alarms.size, 0);

  assert.deepEqual(await updates.setEnabled(true), { supported: true, enabled: true });
  assert.equal(storage.automaticUpdates, true);
  await events.alarm({ name: "spool-update" });
  assert.deepEqual([...alarms.keys()], ["spool-update", "spool-update-when-idle"]);

  assert.deepEqual(await updates.setEnabled(false), { supported: true, enabled: false });
  assert.equal(storage.automaticUpdates, false);
  assert.equal(alarms.size, 0);
  busy = false;
  await events.alarm({ name: "spool-update-when-idle" });
  await events.startup();
  assert.equal(alarms.size, 0);
  assert.deepEqual(calls, []);
});

test("a saved choice takes precedence over the legacy opt-in marker after restarting", async context => {
  const { alarms, events, calls } = chromeFixture(context, { token: "a".repeat(32) }, false);
  const updates = watchManagedUpdates(operation => operation(), () => false);
  await events.startup();
  assert.deepEqual(await updates.getSettings(), { supported: true, enabled: false });
  assert.equal(alarms.size, 0);
  assert.deepEqual(calls, []);
});
