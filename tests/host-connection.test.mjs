import assert from "node:assert/strict";
import test from "node:test";
import { connectHost } from "../ui/host-connection.js";

function ports(context) {
  const opened = [];
  context.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.chrome = { runtime: {
    connect() {
      const port = { closed: false };
      port.onMessage = { addListener: handler => { port.message = handler; } };
      port.onDisconnect = { addListener: handler => { port.closedByHost = handler; } };
      port.disconnect = () => { port.closed = true; };
      opened.push(port);
      return port;
    },
  } };
  context.after(() => { delete globalThis.chrome; });
  return opened;
}

test("stops retrying if the worker never sends an initial job list", (context) => {
  const opened = ports(context);
  const status = [];
  const dispose = connectHost({ onStatus: value => status.push(value), onJobs: assert.fail });
  context.after(dispose);
  for (let attempt = 0; attempt < 3; attempt++) {
    context.mock.timers.tick(2000);
    context.mock.timers.tick(500);
  }
  assert.equal(status.at(-1), "failed");
  assert.equal(opened.length, 3);
  assert(opened.every(port => port.closed));
});

test("recovers from a worker disconnect and accepts a new snapshot", (context) => {
  const opened = ports(context);
  const status = [];
  const jobs = [];
  const dispose = connectHost({ onStatus: value => status.push(value), onJobs: value => jobs.push(value) });
  context.after(dispose);
  opened[0].message({ jobs: [] });
  opened[0].closedByHost();
  context.mock.timers.tick(500);
  opened[1].message({ jobs: [{ id: "new" }] });
  context.mock.timers.tick(2000);
  assert.deepEqual(status, ["connecting", "connected", "connecting", "connected"]);
  assert.deepEqual(jobs, [[], [{ id: "new" }]]);
});
