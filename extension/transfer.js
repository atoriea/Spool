import { t } from "./i18n.js";
import { mediaUrl } from "./source.js";
import { dash, HlsParser } from "./vendor/playlists.mjs";

const CHUNK = 4 * 1024 * 1024;
const PARALLEL = 3;
const incomplete = () =>
  new Error(t("incompleteFile"));

export function isRetryableStatus(status) {
  return status === 502 || status === 503 || status === 504;
}

async function* bodyChunks(response) {
  if (!response.body) throw incomplete();
  const reader = response.body.getReader();
  try {
    while (true) {
      let timeout;
      try {
        const { done, value } = await Promise.race([
          reader.read(),
          new Promise((_, reject) => {
            timeout = setTimeout(
              () =>
                reject(new Error(t("transferStopped"))),
              30000,
            );
          }),
        ]);
        if (done) return;
        yield value;
      } finally {
        clearTimeout(timeout);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
async function partBlob(response) {
  const pieces = [];
  for await (const bytes of bodyChunks(response)) pieces.push(bytes);
  return new Blob(pieces);
}
async function get(url, signal, range) {
  const address = mediaUrl(url);
  if (
    range &&
    (!Number.isSafeInteger(range.offset) ||
      range.offset < 0 ||
      !Number.isSafeInteger(range.length) ||
      range.length <= 0 ||
      !Number.isSafeInteger(range.offset + range.length))
  )
    throw incomplete();
  const headers = range
    ? {
        Range:
          "bytes=" + range.offset + "-" + (range.offset + range.length - 1),
      }
    : {};
  for (let attempt = 0; ; attempt++) {
    const timer = new AbortController();
    const deadline = setTimeout(() => timer.abort(), 25000);
    try {
      const response = await fetch(address, {
        headers,
        signal: AbortSignal.any([signal, timer.signal]),
        credentials: "omit",
      });
      mediaUrl(response.url);
      if (response.ok) return response;
      await response.body?.cancel();
      if (attempt === 0 && isRetryableStatus(response.status)) continue;
      throw new Error(
        t("transferHttp", response.status),
      );
    } finally {
      clearTimeout(deadline);
    }
  }
}

function byQuality(list, job, size, bitrate) {
  const cap = Number(job.quality) || Infinity;
  const eligible = list.filter((item) => size(item) <= cap);
  return (eligible.length ? eligible : list).toSorted(
    (a, b) =>
      (eligible.length ? size(b) - size(a) : size(a) - size(b)) ||
      bitrate(b) - bitrate(a),
  )[0];
}

function fileTracks(streams, job) {
  const clear = streams.filter(
    (f) => f.url && !f.drmFamilies?.length && !f.drmTrackType,
  );
  const videos = clear.filter((f) => f.mimeType?.startsWith("video/"));
  const audio = clear
    .filter((f) => f.mimeType?.startsWith("audio/"))
    .sort(
      (a, b) =>
        Number(!!b.audioTrack?.audioIsDefault) -
          Number(!!a.audioTrack?.audioIsDefault) ||
        Number(!!a.isDrc) - Number(!!b.isDrc) ||
        b.bitrate - a.bitrate,
    )[0];
  const size = (f) => Math.min(f.width || Infinity, f.height || Infinity);
  const combined = videos.filter(
    (f) =>
      f.audioQuality || f.audioChannels || /,\s*(mp4a|opus)/i.test(f.mimeType),
  );
  const picture = byQuality(
    audio ? videos : combined,
    job,
    size,
    (f) => f.bitrate || 0,
  );
  const chosen =
    job.format === "mp3"
      ? [audio || combined[0]]
      : picture && combined.includes(picture)
        ? [picture]
        : [picture, audio];
  if (chosen.some((f) => !f)) return null;
  return chosen.map((f) => ({
    url: mediaUrl(f.url).href,
    length: Number(f.contentLength) || 0,
  }));
}

function hls(text) {
  if (!text.trimStart().startsWith("#EXTM3U"))
    throw new Error(t("hlsUnreadable"));
  if (/^#EXT-X-(?:SESSION-)?KEY:.*\bMETHOD=(?!NONE(?:,|$))/im.test(text))
    throw new Error(t("hlsProtected"));
  const parser = new HlsParser();
  parser.push(text);
  parser.end();
  return parser.manifest;
}

async function playlistTracks(address, type, job, signal) {
  const res = await get(address, signal);
  const text = await (await partBlob(res)).text();
  if (
    type === "dash" &&
    (/<(?:\w+:)?ContentProtection\b/i.test(text) ||
      /type=["']dynamic["']/.test(text))
  ) {
    throw new Error(t("playlistProtected"));
  }
  const main =
    type === "dash" ? dash(text, { manifestUri: res.url }) : hls(text);
  const variants = main.playlists || [];
  const variant = byQuality(
    variants,
    job,
    (v) => {
      const r = v.attributes?.RESOLUTION;
      return r ? Math.min(r.width, r.height) : 0;
    },
    (v) => v.attributes?.BANDWIDTH || 0,
  );
  const groups = main.mediaGroups?.AUDIO || {};
  const audioGroup =
    groups[variant?.attributes?.AUDIO] || Object.values(groups)[0] || {};
  const renditions = Object.values(audioGroup);
  const preferred = renditions.find((a) => a.default) || renditions[0];
  const audio =
    preferred?.playlists?.[0] || (preferred?.uri ? preferred : null);
  const selected =
    job.format === "mp3" && audio
      ? [audio]
      : [variant || main, ...(audio ? [audio] : [])];
  return Promise.all(
    selected.map(async (entry) => {
      let base = res.url,
        list = entry;
      if (type === "hls" && entry !== main) {
        const child = await get(new URL(entry.uri, base), signal);
        base = child.url;
        list = hls(await (await partBlob(child)).text());
      }
      if (list.contentProtection || list.endList === false)
        throw new Error(t("finishedOnly"));
      if (!list.segments?.length && list.sidx?.resolvedUri)
        return { url: mediaUrl(list.sidx.resolvedUri).href };
      const parts = [];
      let lastInit = "";
      for (const segment of list.segments || []) {
        if (segment.key || segment.discontinuity || segment.gap)
          throw new Error(
            t("splitIncomplete"),
          );
        const part = (s) => ({
          url: mediaUrl(new URL(s.resolvedUri || s.uri, base)).href,
          range: s.byterange,
        });
        if (segment.map) {
          const init = part(segment.map);
          const key = JSON.stringify(init);
          if (key !== lastInit) {
            parts.push(init);
            lastInit = key;
          }
        }
        parts.push(part(segment));
      }
      if (!parts.length || (type === "hls" && !list.endList))
        throw new Error(t("playlistIncomplete"));
      return { parts };
    }),
  );
}

export function planFileTransfer(data, job) {
  const sd = data.streamingData || {};
  const tracks = fileTracks(
    [...(sd.formats || []), ...(sd.adaptiveFormats || [])],
    job,
  );
  if (tracks) return tracks;
  if (sd.playerFileUrl) return [{ url: mediaUrl(sd.playerFileUrl).href }];
  return null;
}

export async function planPlaylistTransfer(data, job, signal) {
  const sd = data.streamingData || {};
  if (sd.dashManifestUrl)
    return playlistTracks(sd.dashManifestUrl, "dash", job, signal);
  if (sd.hlsManifestUrl)
    return playlistTracks(sd.hlsManifestUrl, "hls", job, signal);
  return null;
}

function verifyRange(response, range, total) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
    response.headers.get("Content-Range") || "",
  );
  if (
    response.status !== 206 ||
    !match ||
    Number(match[1]) !== range.offset ||
    Number(match[2]) !== range.offset + range.length - 1 ||
    Number(match[3]) <= Number(match[2]) ||
    (total && Number(match[3]) !== total)
  ) {
    throw incomplete();
  }
}
async function writeTrack(spec, writer, signal, progress) {
  if (spec.stream) {
    let bytes = 0;
    for await (const chunk of bodyChunks({ body: spec.stream })) {
      signal.throwIfAborted();
      await writer.write(chunk);
      bytes += chunk.byteLength;
    }
    if (!bytes) throw incomplete();
    return;
  }
  if (spec.parts) {
    for (let i = 0; i < spec.parts.length; i += PARALLEL) {
      const batch = await Promise.all(
        spec.parts.slice(i, i + PARALLEL).map(async (part) => {
          const r = await get(part.url, signal, part.range);
          if (part.range) verifyRange(r, part.range);
          const blob = await partBlob(r);
          if (!blob.size || (part.range && blob.size !== part.range.length))
            throw incomplete();
          return blob;
        }),
      );
      for (const part of batch) await writer.write(part);
      progress((i + batch.length) / spec.parts.length);
    }
    return;
  }
  const total = spec.length || 0;
  const firstRange = total
    ? { offset: 0, length: Math.min(CHUNK, total) }
    : undefined;
  const first = await get(spec.url, signal, firstRange);
  if (first.status === 200) {
    const expected = total || Number(first.headers.get("content-length"));
    let size = 0;
    for await (const bytes of bodyChunks(first)) {
      if (expected && size + bytes.byteLength > expected) throw incomplete();
      await writer.write(bytes);
      size += bytes.byteLength;
      progress(expected ? size / expected : 0);
    }
    if (!size || (expected && size !== expected)) throw incomplete();
    return;
  }
  if (!firstRange) throw incomplete();
  async function readRange(response, range) {
    verifyRange(response, range, total);
    const blob = await partBlob(response);
    if (blob.size !== range.length) throw incomplete();
    return blob;
  }
  await writer.write(await readRange(first, firstRange));
  progress(firstRange.length / total);
  for (let offset = CHUNK; offset < total; offset += CHUNK * PARALLEL) {
    const requests = [];
    for (
      let p = offset;
      p < Math.min(total, offset + CHUNK * PARALLEL);
      p += CHUNK
    ) {
      const range = { offset: p, length: Math.min(CHUNK, total - p) };
      requests.push(
        get(spec.url, signal, range).then((r) => readRange(r, range)),
      );
    }
    for (const blob of await Promise.all(requests)) await writer.write(blob);
    progress(Math.min(1, (offset + CHUNK * PARALLEL) / total));
  }
}

export async function downloadTracks(tracks, dir, signal, notify) {
  const controller = new AbortController();
  const combined = AbortSignal.any([signal, controller.signal]);
  const progress = tracks.map(() => 0);
  const results = await Promise.allSettled(
    tracks.map(async (spec, index) => {
      const file = await dir.getFileHandle("input-" + index, { create: true });
      const writer = await file.createWritable();
      try {
        await writeTrack(spec, writer, combined, (value) => {
          progress[index] = value;
          notify(
            Math.min(
              99,
              Math.round(
                (100 * progress.reduce((a, b) => a + b, 0)) / progress.length,
              ),
            ),
          );
        });
        await writer.close();
        return await file.getFile();
      } catch (error) {
        controller.abort(error);
        await writer.abort().catch(() => {});
        throw error;
      }
    }),
  );
  if (controller.signal.aborted) throw controller.signal.reason;
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return results.map((r) => r.value);
}
