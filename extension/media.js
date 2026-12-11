import { t, useCatalog } from "./i18n.js";
import {
  Input,
  Output,
  BlobSource,
  StreamTarget,
  MP4,
  WEBM,
  MPEG_TS,
  Mp4OutputFormat,
  Mp3OutputFormat,
  EncodedPacketSink,
  EncodedAudioPacketSource,
  EncodedVideoPacketSource,
  Conversion,
} from "./vendor/mediabunny.mjs";
import { registerMp3Encoder } from "./vendor/mp3.mjs";
import { download, prepareDownload } from "./engine.js";

globalThis[Symbol.for("@mediabunny/mp3-encoder:workerUrl")] =
  chrome.runtime.getURL("vendor/mp3-worker.js");
registerMp3Encoder();
const host = (cmd, id, fields = {}) =>
  chrome.runtime.sendMessage({ to: "host", cmd, id, ...fields });
const scratch = navigator.storage
  .getDirectory()
  .then((root) => root.getDirectoryHandle("spool-export", { create: true }));
let objectUrl;
let transferController;
async function outputFile(name, format) {
  const handle = await (await scratch).getFileHandle(name, { create: true });
  const target = new StreamTarget(await handle.createWritable(), {
    chunked: true,
    chunkSize: 2 ** 20,
  });
  return { handle, output: new Output({ format, target }) };
}
async function copyTrack(track, source, origin) {
  const config = await track.getDecoderConfig();
  let first = true;
  for await (const packet of new EncodedPacketSink(track).packets()) {
    const sample = origin
      ? packet.clone({ timestamp: packet.timestamp - origin })
      : packet;
    await source.add(sample, first ? { decoderConfig: config } : undefined);
    first = false;
  }
  source.close();
}
async function assertComplete(track, duration, origin) {
  const start = (await track.getFirstTimestamp()) - origin;
  const end = (await track.computeDuration()) - origin;
  // Public video metadata may round the duration to whole seconds.
  const tolerance = 1.15;
  if (
    !Number.isFinite(end) ||
    start > tolerance ||
    end < duration - tolerance ||
    end > duration + tolerance
  ) {
    throw new Error(t("durationMissing"));
  }
  // B-frames arrive in decode order, so adjacent presentation intervals can merge later.
  const spans = [];
  for await (const packet of new EncodedPacketSink(track).packets(
    undefined,
    undefined,
    { metadataOnly: true },
  )) {
    let lo = packet.timestamp - origin,
      hi = lo + packet.duration;
    for (let i = spans.length - 1; i >= 0; i--) {
      const span = spans[i];
      if (lo > span.end + 0.32 || hi < span.start - 0.32) continue;
      lo = Math.min(lo, span.start);
      hi = Math.max(hi, span.end);
      spans.splice(i, 1);
    }
    spans.push({ start: lo, end: hi });
    if (spans.length > 32) break;
  }
  if (
    spans.length !== 1 ||
    spans[0].start > tolerance ||
    spans[0].end < duration - tolerance
  ) {
    throw new Error(t("durationGap"));
  }
}
function inputFile(blob) {
  return new Input({
    formats: [MP4, WEBM, MPEG_TS],
    source: new BlobSource(blob),
  });
}
async function exportFile(m, job) {
  const inputs = m.files.map(inputFile);
  let writer;
  try {
    const audioTracks = await Promise.all(
      inputs.map((input) => input.getPrimaryAudioTrack()),
    );
    const audio = audioTracks.find(Boolean);
    if (!audio) throw new Error(t("audioMissing"));
    const audioStart = await audio.getFirstTimestamp();
    if (job.format === "mp3") {
      await assertComplete(audio, m.duration, audioStart);
      writer = await outputFile("result", new Mp3OutputFormat());
      const convert = await Conversion.init({
        input: inputs[audioTracks.indexOf(audio)],
        output: writer.output,
        video: { discard: true },
        audio: { codec: "mp3", bitrate: Number(job.quality) * 1000 },
      });
      if (!convert.isValid)
        throw new Error(t("audioConversion"));
      await convert.execute();
    } else {
      const video = (
        await Promise.all(inputs.map((input) => input.getPrimaryVideoTrack()))
      ).find(Boolean);
      if (!video) throw new Error(t("videoMissing"));
      const origin = Math.min(audioStart, await video.getFirstTimestamp());
      await Promise.all([
        assertComplete(audio, m.duration, origin),
        assertComplete(video, m.duration, origin),
      ]);
      const width = await video.getDisplayWidth(),
        height = await video.getDisplayHeight();
      const cap = Number(job.quality) || Infinity;
      const scale = cap / Math.min(width, height);
      if (
        inputs.length === 1 &&
        scale >= 1 &&
        (await inputs[0].getFormat()) === MP4
      ) {
        return m.files[0].slice(0, m.files[0].size, "video/mp4");
      }
      writer = await outputFile(
        scale < 1 ? "mux" : "result",
        new Mp4OutputFormat(),
      );
      const picture = new EncodedVideoPacketSource(await video.getCodec());
      const sound = new EncodedAudioPacketSource(await audio.getCodec());
      writer.output.addVideoTrack(picture);
      writer.output.addAudioTrack(sound);
      await writer.output.start();
      await Promise.all([
        copyTrack(video, picture, origin),
        copyTrack(audio, sound, origin),
      ]);
      await writer.output.finalize();
      if (scale < 1) {
        const source = inputFile(await writer.handle.getFile());
        inputs.push(source);
        writer = await outputFile("result", new Mp4OutputFormat());
        const convert = await Conversion.init({
          input: source,
          output: writer.output,
          video: {
            width: Math.max(2, Math.round((width * scale) / 2) * 2),
            height: Math.max(2, Math.round((height * scale) / 2) * 2),
            codec: "avc",
          },
        });
        if (!convert.isValid)
          throw new Error(
            t("videoConversion"),
          );
        await convert.execute();
      }
    }
    const blob = await writer.handle.getFile();
    if (!blob.size) throw new Error(t("emptyFile"));
    // OPFS scratch files have no extension. Chrome uses the Blob MIME type when naming downloads.
    return blob.slice(
      0,
      blob.size,
      job.format === "mp3" ? "audio/mpeg" : "video/mp4",
    );
  } catch (error) {
    if (writer && writer.output.state !== "finalized")
      await writer.output.cancel().catch(() => {});
    throw error;
  } finally {
    for (const input of inputs) input.dispose();
  }
}
async function clean() {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
  const dir = await scratch;
  for (const name of ["result", "mux", "input-0", "input-1"])
    await dir.removeEntry(name).catch(() => {});
}
async function saveBlob(job, blob) {
  objectUrl = URL.createObjectURL(blob);
  const reply = await host("file", job.id, { url: objectUrl });
  if (reply?.error) throw new Error(reply.error);
}

async function direct(job, controller, source, language) {
  let stage = "prepare",
    percent = null,
    last = 0;
  const signal = controller.signal;
  const progress = (fields = {}) =>
    host("progress", job.id, { stage, percent, ...fields }).catch(() => {});
  const heartbeat = setInterval(() => progress(), 12000);
  try {
    // Offscreen documents expose chrome.runtime but may lack chrome.i18n.
    if (!chrome.i18n) {
      const catalog = ["ko", "ja"].includes(language) ? language : "en";
      const response = await fetch(chrome.runtime.getURL(`_locales/${catalog}/messages.json`));
      useCatalog(await response.json());
    }
    await clean();
    const plan = await prepareDownload(job, source, signal);
    stage = "transfer";
    await progress({ title: plan.details.title });
    const dir = await scratch;
    const update = (value) => {
      percent = value;
      if (Date.now() - last >= 500) {
        last = Date.now();
        progress();
      }
    };
    const files = await download(
      plan,
      job,
      dir,
      signal,
      update,
      async (url, request, previousMedia) => {
        request.signal.throwIfAborted();
        const result = await host("mediaPart", job.id, {
          url: url.href,
          previousMedia,
          body: request.body.toBase64(),
        });
        request.signal.throwIfAborted();
        if (!result?.status || result.error)
          throw new Error(
            result?.error || t("segmentMissing"),
          );
        return new Response(
          result.body ? Uint8Array.fromBase64(result.body) : null,
          {
            status: result.status,
            headers: { "Content-Type": result.contentType },
          },
        );
      },
    );
    stage = "process";
    percent = null;
    await progress();
    signal.throwIfAborted();
    const blob = await exportFile(
      { files, duration: Number(plan.details.lengthSeconds) },
      job,
    );
    signal.throwIfAborted();
    await saveBlob(job, blob);
  } catch (error) {
    if (!signal.aborted)
      await host("error", job.id, { message: error.message });
  } finally {
    clearInterval(heartbeat);
    if (transferController === controller) transferController = null;
  }
}

async function handle(m, sender) {
  if (sender.url !== chrome.runtime.getURL("background.js")) return {};
  if (m.cmd === "ready") return { ready: true };
  if (m.cmd === "start") {
    if (transferController) throw new Error(t("alreadyRunning"));
    transferController = new AbortController();
    direct(m.job, transferController, m.source, m.locale?.split("-")[0]).catch(() => {});
    return { accepted: true };
  }
  if (m.cmd === "release") {
    transferController?.abort();
    await clean();
  }
  return {};
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m?.to !== "media") return;
  handle(m, sender).then(reply, (error) => reply({ error: error.message }));
  return true;
});
