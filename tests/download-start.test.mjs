import assert from "node:assert/strict";
import test from "node:test";
import { downloadOptions } from "../extension/download-options.js";

test("saves titles without the video ID even with older filename settings", () => {
  const job = { title: "Clips: A/B", videoId: "abcdefghijk", format: "mp4", filenameStyle: "title-id" };
  assert.deepEqual(downloadOptions(job, "blob:video"), {
    url: "blob:video",
    filename: "Spool/Clips A B.mp4",
    conflictAction: "uniquify",
  });
});

test("uses the selected folder, safe filename, and Chrome file picker", () => {
  const job = { title: "NUL.test", videoId: "abcdefghijk", format: "mp3" };
  assert.equal(downloadOptions({ ...job, downloadLocation: "default" }, "blob:audio").filename, "_NUL.test.mp3");
  const options = downloadOptions({ ...job, downloadLocation: "ask" }, "blob:audio");
  assert.equal(options.filename, "_NUL.test.mp3");
  assert.equal(options.saveAs, true);
});

test("replaces a loaded offscreen document with no message listener", async (context) => {
  let exists = true;
  let closed = 0;
  let created = 0;
  const messages = [];
  context.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.chrome = {
    runtime: {
      getURL: path => "chrome-extension://spool/" + path,
      getContexts: async () => exists ? [{}] : [],
      async sendMessage(message) {
        messages.push(message);
        if (!created) throw new Error("Could not establish connection. Receiving end does not exist.");
        return { ready: true };
      },
    },
    offscreen: {
      async closeDocument() { exists = false; closed++; },
      async createDocument() { exists = true; created++; },
    },
  };
  context.after(() => { delete globalThis.chrome; });

  const { prepareMediaDocument } = await import("../extension/media-connection.js");
  const ready = prepareMediaDocument();
  for (let attempt = 0; attempt < 5; attempt++) {
    await new Promise(resolve => setImmediate(resolve));
    context.mock.timers.tick(100);
  }
  assert.equal(await ready, true);
  assert.equal(closed, 1);
  assert.equal(created, 1);
  assert.equal(messages.length, 6);
  assert(messages.every(message => message.cmd === "ready"));
});
