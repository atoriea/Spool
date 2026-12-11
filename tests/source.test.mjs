import assert from "node:assert/strict";
import test from "node:test";
import "./chrome-i18n.mjs";
import { sabrSource, tabSource } from "../extension/source.js";
import { prepareDownload } from "../extension/engine.js";

const id = "testVideo01";
async function inspect(
  currentSrc,
  streamingData = {},
  mediaKeys = null,
  config = null,
) {
  const player = {
    classList: { contains: () => false },
    querySelector: () => ({ currentSrc, mediaKeys }),
    getPlayerResponse: () => ({
      playabilityStatus: { status: "OK" },
      videoDetails: { videoId: id, lengthSeconds: "715" },
      streamingData,
    }),
  };
  globalThis.document = { querySelector: () => player };
  globalThis.location = new URL("https://www.youtube.com/watch?v=" + id);
  globalThis.ytcfg = {
    get: (key) =>
      config?.INNERTUBE_API_KEY ? config[key] : config,
  };
  try {
    return await tabSource(id);
  } finally {
    delete globalThis.document;
    delete globalThis.location;
    delete globalThis.ytcfg;
  }
}

test("the ready player's YouTube file or playlist is preserved verbatim", async () => {
  for (const [path, key] of [
    ["clip.mp4?expire=123", "playerFileUrl"],
    ["api/manifest/dash/id/123", "dashManifestUrl"],
    ["stream.m3u8", "hlsManifestUrl"],
  ]) {
    const href = "https://media.googlevideo.com/" + path;
    assert.equal((await inspect(href)).candidates[0].streamingData[key], href);
  }
});

test("byte ranges, chunks and external files are not offered as full videos", async () => {
  for (const href of [
    "https://media.googlevideo.com/clip.mp4?range=0-10",
    "https://media.googlevideo.com/clip.mp4?sq=1",
    "https://example.org/clip.mp4",
    "https://user@media.googlevideo.com/file.mp4",
    "https://media.googlevideo.com:444/file.mp4",
  ]) {
    assert.equal(
      (await inspect(href)).candidates[0].streamingData.playerFileUrl,
      undefined,
    );
  }
});

test("a media URL for an adaptive track stays attached to its matching itag", async () => {
  const href = "https://media.googlevideo.com/videoplayback?itag=140";
  const {
    candidates: [source],
  } = await inspect(href, {
    adaptiveFormats: [{ itag: 137 }, { itag: 140 }],
  });
  assert.equal(source.streamingData.adaptiveFormats[0].url, undefined);
  assert.equal(source.streamingData.adaptiveFormats[1].url, href);
  assert.equal(source.streamingData.playerFileUrl, undefined);
  assert.deepEqual(await inspect(href, {}, {}), { unavailable: true });
});

test("uses the current page's client context and same-origin player API for an independent download", async (t) => {
  const context = { client: { clientName: "WEB", clientVersion: "test" } };
  const track = {
    url: "https://media.googlevideo.com/video.mp4",
    mimeType: "video/mp4",
  };
  t.mock.method(globalThis, "fetch", async (url, input) => {
    assert.equal(url.origin, "https://www.youtube.com");
    assert.equal(url.pathname, "/youtubei/v1/player");
    assert.equal(input.method, "POST");
    assert.equal(input.credentials, "same-origin");
    assert.deepEqual(JSON.parse(input.body), { context, videoId: id });
    return Response.json({
      playabilityStatus: { status: "OK" },
      videoDetails: {
        videoId: id,
        lengthSeconds: "715",
        title: "From the API",
      },
      streamingData: { formats: [track] },
    });
  });
  const result = await inspect("blob:ignored", {}, null, context);
  const fromApi = result.candidates.find(
    (candidate) => candidate.videoDetails.title === "From the API",
  );
  assert.equal(fromApi.streamingData.formats[0].url, track.url);
});

const sabrUrl = "https://fixture.googlevideo.com/videoplayback?c=WEB";
function response(version) {
  return {
    playabilityStatus: { status: "OK" },
    videoDetails: { videoId: id, lengthSeconds: "715" },
    streamingData: {
      serverAbrStreamingUrl: sabrUrl,
      adaptiveFormats: [
        { itag: 140, lastModified: "123", mimeType: "audio/mp4" },
      ],
    },
    playerConfig: {
      mediaCommonConfig: {
        mediaUstreamerRequestConfig: { videoPlaybackUstreamerConfig: "AA==" },
      },
    },
    responseContext: {
      serviceTrackingParams: version
        ? [{ params: [{ key: "cver", value: version }] }]
        : [],
    },
  };
}
const job = { videoId: id, format: "mp3", quality: "192" };
const signal = new AbortController().signal;

test("uses a full file from the alternate client when the native player only offers SABR", async (t) => {
  const alternateUrl = "https://fixture.googlevideo.com/audio.m4a";
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url, input) => {
    requests++;
    assert.equal(url.pathname, "/youtubei/v1/player");
    assert.equal(url.searchParams.get("key"), "test-key");
    assert.equal(input.credentials, "omit");
    assert.equal(input.headers["X-Goog-Visitor-Id"], "test-visitor");
    const body = JSON.parse(input.body);
    assert.equal(body.videoId, id);
    assert.equal(body.context.client.clientName, "VISIONOS");
    return Response.json({
      playabilityStatus: { status: "OK" },
      videoDetails: { videoId: id, lengthSeconds: "715" },
      streamingData: {
        adaptiveFormats: [{
          itag: 140,
          url: alternateUrl,
          mimeType: 'audio/mp4; codecs="mp4a.40.2"',
        }],
      },
    });
  });
  globalThis.ytInitialPlayerResponse = response("2.20261206.00.00");
  try {
    const source = await inspect("blob:media", {}, null, {
      INNERTUBE_API_KEY: "test-key",
      VISITOR_DATA: "test-visitor",
    });
    const plan = await prepareDownload(job, source, signal);
    assert.equal(requests, 1);
    assert.equal(plan.type, "files");
    assert.equal(plan.tracks[0].url, alternateUrl);
  } finally {
    delete globalThis.ytInitialPlayerResponse;
  }
});

test("ignores alternate responses for a different or protected video", async (t) => {
  let alternateId = "otherVideo01";
  let protectedTrack = false;
  t.mock.method(globalThis, "fetch", async () => Response.json({
    playabilityStatus: { status: "OK" },
    videoDetails: { videoId: alternateId, lengthSeconds: "715" },
    streamingData: {
      licenseInfos: protectedTrack ? [{}] : [],
      adaptiveFormats: [{
        itag: 140,
        url: "https://fixture.googlevideo.com/audio.m4a",
        mimeType: "audio/mp4",
      }],
    },
  }));
  const config = { INNERTUBE_API_KEY: "test-key" };
  const wrongVideo = await inspect("blob:media", {}, null, config);
  assert.equal(wrongVideo.candidates.length, 1);
  alternateId = id;
  protectedTrack = true;
  const protectedVideo = await inspect("blob:media", {}, null, config);
  assert.equal(protectedVideo.candidates.length, 1);
});

test("prefers a complete file offered by a later response for the same video", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("The direct file should be selected before requesting a playlist");
  });
  const player = response("2.20261206.00.00");
  player.streamingData.hlsManifestUrl = "https://fixture.googlevideo.com/clip.m3u8";
  const wholeFile = "https://fixture.googlevideo.com/clip.mp4";
  const file = {
    videoDetails: player.videoDetails,
    streamingData: {
      formats: [{ url: wholeFile, mimeType: 'video/mp4; codecs="avc1, mp4a"' }],
    },
  };
  const result = await prepareDownload(
    { videoId: id, format: "mp4", quality: "720" },
    { candidates: [player, file] },
    signal,
  );
  assert.equal(result.type, "files");
  assert.equal(result.tracks[0].url, wholeFile);
  assert.equal(network.mock.callCount(), 0);
});

test("prefers the SABR response that matches a successful current-tab request", async () => {
  const raw = response("2.20261206.00.00");
  const native = response("2.20261206.00.00");
  native.streamingData.serverAbrStreamingUrl = sabrUrl + "&id=active&n=initial";
  const observed = sabrUrl + "&id=active&n=processed&rn=4";
  const result = await prepareDownload(
    job,
    { candidates: [raw, native], playerRequests: [observed] },
    signal,
  );
  assert.equal(result.session.url, observed);
  assert.equal(result.session.fromPlayer, true);
});

test("checks protected responses before choosing a file for the same video", async () => {
  const file = response();
  file.streamingData.adaptiveFormats[0].url =
    "https://fixture.googlevideo.com/audio.m4a";
  const protectedResponse = response();
  protectedResponse.streamingData.licenseInfos = [true];
  await assert.rejects(
    prepareDownload(job, { candidates: [file, protectedResponse] }, signal),
    /보호된 영상/,
  );
});

test("derives client information from the same video when ytcfg is missing", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("Unexpected request");
  });
  globalThis.ytInitialPlayerResponse = response("2.20261206.00.00");
  try {
    const result = await prepareDownload(
      job,
      await inspect("blob:media"),
      signal,
    );
    assert.equal(result.type, "sabr");
    assert.deepEqual(result.session, {
      url: sabrUrl,
      config: "AA==",
      clientName: 1,
      clientVersion: "2.20261206.00.00",
    });
    assert.equal(result.formats[0].itag, 140);
    assert.equal(network.mock.callCount(), 0);
  } finally {
    delete globalThis.ytInitialPlayerResponse;
  }
});

test("tries public metadata when the tab has an incomplete SABR configuration", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url, "https://www.youtube.com/watch?v=" + id);
    return new Response(
      "<script>var ytInitialPlayerResponse = " +
        JSON.stringify(response("2.20261206.00.00")) +
        ";</script>",
    );
  });
  const result = await prepareDownload(
    job,
    { candidates: [response()] },
    signal,
  );
  assert.equal(result.type, "sabr");
  assert.equal(result.session.clientVersion, "2.20261206.00.00");
});

test("reports the specific missing value and ignores a different client's page version", () => {
  const result = sabrSource(response(), {
    type: "MWEB",
    number: 2,
    version: "2.20261206.00.00",
  });
  assert.match(result.issue, /클라이언트 버전/);
  assert.equal(result.session, undefined);
});

test("accepts the observed Google Video request only for the same playback URL", () => {
  const data = response("2.20261206.00.00");
  const original = sabrUrl + "&id=selected&expire=123&n=initial";
  data.streamingData.serverAbrStreamingUrl = original;
  const issued =
    original.replace("n=initial", "n=issued") + "&rn=4&cver=2.20261206.00.00";
  for (const invalid of [
    issued.replace("id=selected", "id=other"),
    issued + "&pot=unexpected",
    issued.replace("fixture.googlevideo.com", "other.googlevideo.com"),
  ])
    assert.equal(sabrSource(data, {}, [invalid]).session.url, original);
  assert.equal(sabrSource(data, {}, [issued]).session.url, issued);
});
