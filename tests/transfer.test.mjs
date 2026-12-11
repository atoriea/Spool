import assert from "node:assert/strict";
import test from "node:test";
import "./chrome-i18n.mjs";
import { downloadTracks } from "../extension/transfer.js";

test("downloads a small known file by verified byte range", async (t) => {
  const bytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 251);
  const address = "https://fixture.googlevideo.com/videoplayback?itag=140";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url: url.href, range: options.headers.Range });
    const response = new Response(bytes, {
      status: 206,
      headers: { "Content-Range": `bytes 0-${bytes.length - 1}/${bytes.length}` },
    });
    Object.defineProperty(response, "url", { value: address });
    return response;
  });
  const written = [];
  const dir = {
    async getFileHandle() {
      return {
        async createWritable() {
          return {
            async write(chunk) { written.push(chunk); },
            async close() {},
            async abort() {},
          };
        },
        async getFile() { return new Blob(written); },
      };
    },
  };
  const progress = [];
  const [file] = await downloadTracks(
    [{ url: address, length: bytes.length }],
    dir,
    new AbortController().signal,
    (value) => progress.push(value),
  );
  assert.deepEqual(requests, [
    { url: address, range: `bytes=0-${bytes.length - 1}` },
  ]);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), bytes);
  assert.deepEqual(progress, [99]);
});
