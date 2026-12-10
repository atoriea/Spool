import { t } from "./i18n.js";
import { mediaUrl } from "./source.js";
import { downloadTracks, isRetryableStatus } from "./transfer.js";
import {
  buildSabrFormat,
  EnabledTrackTypes,
  SabrStream,
} from "./vendor/googlevideo.mjs";

function selectFormats(entries, job) {
  const supported = entries.filter(
    (f) =>
      Number.isInteger(f.itag) &&
      /^(?:audio|video)\/(?:mp4|webm)\b/i.test(f.mimeType) &&
      !f.drmTrackType &&
      !f.drmFamilies?.length,
  );
  const size = (f) => Math.min(f.width || Infinity, f.height || Infinity);
  const cap = job.quality === "best" ? Infinity : Number(job.quality);
  const audio = supported
    .filter((f) => f.mimeType.startsWith("audio/"))
    .sort(
      (a, b) =>
        Number(Boolean(b.audioTrack?.audioIsDefault)) -
          Number(Boolean(a.audioTrack?.audioIsDefault)) ||
        Number(Boolean(a.isDrc)) - Number(Boolean(b.isDrc)) ||
        (b.bitrate || 0) - (a.bitrate || 0),
    )[0];
  if (job.format === "mp3") return { audio };
  const videos = supported
    .filter((f) => f.mimeType.startsWith("video/"))
    .sort((a, b) => size(b) - size(a) || (b.bitrate || 0) - (a.bitrate || 0));
  return { audio, video: videos.find((f) => size(f) <= cap) || videos.at(-1) };
}

export async function downloadSabr(plan, job, dir, signal, update, fetchInTab) {
  const { url, config, clientName, clientVersion, fromPlayer, poToken } = plan.session;
  const { audio, video } = selectFormats(plan.formats, job);
  const audioOnly = job.format === "mp3";
  if (!audio || (!audioOnly && !video))
    throw new Error(t("tracksMissing"));
  const audioFormat = buildSabrFormat(audio);
  const videoFormat = video && buildSabrFormat(video);
  let failure;
  let protectionStatus;
  let previousMedia;
  const stream = new SabrStream({
    videoId: job.videoId,
    serverAbrStreamingUrl: url,
    videoPlaybackUstreamerConfig: config,
    clientInfo: { clientName, clientVersion },
    poToken,
    formats: videoFormat ? [audioFormat, videoFormat] : [audioFormat],
    fetchFunction: async (url, options) => {
      const remote = mediaUrl(url);
      if (remote.pathname !== "/videoplayback")
        throw new Error(t("sabrAddress"));
      const request = {
        method: "POST",
        body: options.body,
        signal: AbortSignal.any([signal, options.signal]),
        credentials: "omit",
        redirect: "error",
      };
      let response;
      try {
        // The stream keeps its media cursor when a UMP frame redirects it.
        const send = () =>
          fromPlayer
            ? fetchInTab(remote, request, previousMedia)
            : fetch(remote, request);
        response = await send();
        if (protectionStatus !== 2 && isRetryableStatus(response.status)) {
          await response.body?.cancel().catch(() => {});
          request.signal.throwIfAborted();
          response = await send();
        }
      } catch (error) {
        if (fromPlayer) failure = error;
        throw error;
      }
      if (!response.ok) {
        failure = new Error(
          t("sabrHttp", response.status),
        );
        await response.body?.cancel().catch(() => {});
        throw failure;
      }
      if (response.headers.get("Content-Type") === "application/vnd.yt-ump")
        previousMedia = remote.href;
      return response;
    },
  });
  const abort = () => stream.abort().catch(() => {});
  stream.on("streamProtectionStatusUpdate", ({ status }) => {
    protectionStatus = status;
    if (status !== 3) return;
    failure = new Error(
      t("sabrRejected"),
    );
    abort();
  });
  const durationMs = Number(plan.details.lengthSeconds) * 1000;
  stream.on("trackStateUpdate", ({ audio, video }) => {
    const end = (track) => {
      const range = track.bufferedRangeSummary;
      return range ? range.startTimeMs + range.durationMs : 0;
    };
    const downloaded = audioOnly
      ? end(audio)
      : Math.min(end(audio), end(video));
    update(Math.min(99, Math.floor((downloaded / durationMs) * 100)));
  });
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const { audioStream, videoStream } = stream.start({
      audioFormat,
      videoFormat,
      enabledTrackTypes: audioOnly
        ? EnabledTrackTypes.AUDIO_ONLY
        : EnabledTrackTypes.VIDEO_AND_AUDIO,
      isPostLiveDvr: false,
      maxRetries: 0,
    });
    const sources = audioOnly ? [audioStream] : [audioStream, videoStream];
    return await downloadTracks(
      sources.map((stream) => ({ stream })),
      dir,
      signal,
      () => {},
    );
  } catch {
    signal.throwIfAborted();
    if (failure) throw failure;
    if (protectionStatus === 2)
      throw new Error(t("sabrStalled"));
    throw new Error(t("sabrIncomplete"));
  } finally {
    signal.removeEventListener("abort", abort);
    if (stream.isBusy) await abort();
  }
}
