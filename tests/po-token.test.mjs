import assert from "node:assert/strict";
import test from "node:test";
import "./chrome-i18n.mjs";
import { poTokenFromSabrBody } from "../extension/po-token.js";
import { sabrSource } from "../extension/source.js";
import { SabrStream } from "../extension/vendor/googlevideo.mjs";

function varint(value) {
  const bytes = [];
  do {
    bytes.push((value & 127) | (value >= 128 ? 128 : 0));
    value = Math.floor(value / 128);
  } while (value);
  return bytes;
}

function field(number, data) {
  return [...varint(number * 8 + 2), ...varint(data.length), ...data];
}

function raw(bytes, split = bytes.length) {
  const first = Uint8Array.from(bytes.slice(0, split));
  const second = Uint8Array.from(bytes.slice(split));
  return [first, second]
    .filter((part) => part.length)
    .map((part) => ({ bytes: part.buffer }));
}

test("reads only the nested SABR PO token from a split protobuf body", () => {
  const token = [0, 1, 127, 128, 255];
  const body = [
    ...field(5, [9, 9]),
    ...field(19, [...field(1, [7]), ...field(2, token)]),
    ...field(20, [8]),
  ];
  assert.equal(poTokenFromSabrBody(raw(body, 3)), "AAF_gP8");
  assert.equal(poTokenFromSabrBody(raw(field(19, field(1, token)))), null);
  assert.equal(poTokenFromSabrBody(raw([154, 1, 8, 18, 20, 1])), null);
});

test("passes the observed token to the library's SABR request body", () => {
  const stream = new SabrStream({
    videoId: "testVideo01",
    serverAbrStreamingUrl: "https://fixture.googlevideo.com/videoplayback?c=WEB",
    videoPlaybackUstreamerConfig: "AA==",
    clientInfo: { clientName: 1, clientVersion: "2.20261206.00.00" },
    poToken: "AAF_gP8",
  });
  const body = stream.buildRequestBody({}, undefined, undefined);
  assert.equal(poTokenFromSabrBody(raw(body)), "AAF_gP8");
});

test("selects a token only for the same successful player request", () => {
  const base = "https://fixture.googlevideo.com/videoplayback?c=WEB&id=one&n=initial";
  const observed = base.replace("n=initial", "n=processed") + "&rn=4";
  const response = {
    videoDetails: { videoId: "testVideo01" },
    streamingData: { serverAbrStreamingUrl: base },
    playerConfig: {
      mediaCommonConfig: {
        mediaUstreamerRequestConfig: { videoPlaybackUstreamerConfig: "AA==" },
      },
    },
    responseContext: {
      serviceTrackingParams: [{ params: [{ key: "cver", value: "2.20261206.00.00" }] }],
    },
  };
  const token = { url: observed.replace("rn=4", "rn=3"), token: "AAF_gP8" };
  assert.equal(
    sabrSource(response, {}, [observed], [token]).session.poToken,
    token.token,
  );
  assert.equal(
    sabrSource(response, {}, [observed], [
      { ...token, url: token.url.replace("id=one", "id=other") },
    ]).session.poToken,
    undefined,
  );
});

test("keeps a token only after the native request succeeds", async () => {
  const listeners = {};
  globalThis.chrome = {
    webRequest: {
      onBeforeRequest: { addListener: (handler) => (listeners.before = handler) },
      onCompleted: { addListener: (handler) => (listeners.completed = handler) },
      onErrorOccurred: { addListener: (handler) => (listeners.error = handler) },
    },
    tabs: {
      onRemoved: { addListener: (handler) => (listeners.removed = handler) },
      onUpdated: { addListener: (handler) => (listeners.updated = handler) },
    },
  };
  try {
    const { observedPoTokens } = await import("../extension/media-observation.js");
    const request = {
      requestId: "one",
      tabId: 7,
      initiator: "https://www.youtube.com",
      method: "POST",
      url: "https://fixture.googlevideo.com/videoplayback?id=one",
      requestBody: { raw: raw(field(19, field(2, [1, 2, 3]))) },
    };
    listeners.before(request);
    listeners.completed({ ...request, statusCode: 403 });
    assert.deepEqual(observedPoTokens(7), []);
    listeners.before({ ...request, requestId: "two" });
    listeners.completed({ ...request, requestId: "two", statusCode: 200 });
    assert.deepEqual(observedPoTokens(7), [
      { url: request.url, token: "AQID" },
    ]);
    listeners.updated(7, { url: "https://www.youtube.com/watch?v=otherVideo" });
    assert.deepEqual(observedPoTokens(7), []);
    listeners.before({ ...request, requestId: "three" });
    listeners.completed({ ...request, requestId: "three", statusCode: 200 });
    listeners.removed(7);
    assert.deepEqual(observedPoTokens(7), []);
  } finally {
    delete globalThis.chrome;
  }
});
