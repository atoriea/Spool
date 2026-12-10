import { t } from "./i18n.js";
export function mediaUrl(value) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".googlevideo.com") ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error(t("mediaAddress"));
  }
  return url;
}

// This function is serialized by chrome.scripting and only reads the selected tab.
export async function tabSource(id) {
  if (
    !/^[\w-]{11}$/.test(id) ||
    ![
      "https://www.youtube.com",
      "https://m.youtube.com",
      "https://music.youtube.com",
    ].includes(location.origin)
  )
    return null;
  const player = document.querySelector("#movie_player");
  const playing = player?.getPlayerResponse?.();
  const video = player?.querySelector("video");
  if (
    video?.mediaKeys ||
    playing?.videoDetails?.isLive ||
    playing?.streamingData?.licenseInfos?.length
  )
    return { unavailable: true };
  const matchesVideo = (entry) =>
    entry?.videoDetails?.videoId === id &&
    entry.playabilityStatus?.status === "OK";
  const hasFile = (entry) => {
    const sd = entry?.streamingData;
    return (
      sd?.hlsManifestUrl ||
      sd?.dashManifestUrl ||
      sd?.formats?.some((f) => f.url) ||
      sd?.adaptiveFormats?.some((f) => f.url)
    );
  };
  const streamConfig = (entry) =>
    entry?.playerConfig?.mediaCommonConfig?.mediaUstreamerRequestConfig
      ?.videoPlaybackUstreamerConfig;
  const hasSabr = (entry) =>
    entry?.streamingData?.serverAbrStreamingUrl && streamConfig(entry);
  const pageResponses = [playing, globalThis.ytInitialPlayerResponse].filter(
    matchesVideo,
  );
  let api;
  const context = globalThis.ytcfg?.get?.("INNERTUBE_CONTEXT");
  if (
    context?.client &&
    !pageResponses.some((entry) => hasFile(entry) || hasSabr(entry))
  ) {
    try {
      const response = await fetch(
        new URL("/youtubei/v1/player?prettyPrint=false", location.origin),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          redirect: "error",
          signal: AbortSignal.timeout(6500),
          body: JSON.stringify({ context, videoId: id }),
        },
      );
      if (response.ok) api = await response.json();
    } catch {
      // The local player and public watch page are also metadata sources.
    }
  }
  if (
    matchesVideo(api) &&
    (api.videoDetails.isLive || api.streamingData?.licenseInfos?.length)
  )
    return { unavailable: true };
  if (matchesVideo(api)) pageResponses.push(api);
  const copy = (f) => ({
    itag: f.itag,
    lastModified: f.lastModified,
    approxDurationMs: f.approxDurationMs,
    fps: f.fps,
    xtags: f.xtags,
    url: f.url,
    mimeType: f.mimeType,
    width: f.width,
    height: f.height,
    contentLength: f.contentLength,
    audioChannels: f.audioChannels,
    audioQuality: f.audioQuality,
    audioTrack: { audioIsDefault: !!f.audioTrack?.audioIsDefault },
    isDrc: f.isDrc,
    bitrate: f.bitrate,
    drmFamilies: f.drmFamilies,
    drmTrackType: f.drmTrackType,
  });
  function addCurrentMedia(streams) {
    if (
      player?.classList.contains("ad-showing") ||
      !matchesVideo(playing) ||
      !video?.currentSrc?.startsWith("https:")
    )
      return;
    const url = new URL(video.currentSrc);
    const isWholeSource =
      url.hostname.endsWith(".googlevideo.com") &&
      !url.port &&
      !url.username &&
      !url.password &&
      !["range", "sq", "sabr"].some((key) => url.searchParams.has(key));
    if (isWholeSource) {
      const itag = url.searchParams.get("itag");
      if (/\.m3u8$|\/api\/manifest\/hls_/i.test(url.pathname)) {
        streams.hlsManifestUrl ||= url.href;
      } else if (/\.mpd$|\/api\/manifest\/dash\//i.test(url.pathname)) {
        streams.dashManifestUrl ||= url.href;
      } else if (itag) {
        for (const group of ["formats", "adaptiveFormats"]) {
          const format = streams[group].find((f) => String(f.itag) === itag);
          if (format) format.url ||= url.href;
        }
      } else if (/\.(mp4|webm)$/i.test(url.pathname)) {
        streams.playerFileUrl = url.href;
      }
    }
  }
  const candidates = pageResponses
    .filter(
      ({ videoDetails }) =>
        Number.isFinite(Number(videoDetails.lengthSeconds)) &&
        Number(videoDetails.lengthSeconds) > 0,
    )
    .map((data) => {
      const { streamingData: sd = {}, videoDetails } = data;
      const streamingData = {
        formats: (sd.formats || []).map(copy),
        adaptiveFormats: (sd.adaptiveFormats || []).map(copy),
        serverAbrStreamingUrl: sd.serverAbrStreamingUrl,
        hlsManifestUrl: sd.hlsManifestUrl,
        dashManifestUrl: sd.dashManifestUrl,
        licenseInfos: sd.licenseInfos?.length ? [true] : [],
      };
      addCurrentMedia(streamingData);
      return {
        videoDetails: {
          videoId: id,
          title: videoDetails.title,
          lengthSeconds: videoDetails.lengthSeconds,
          isLive: videoDetails.isLive,
        },
        streamingData,
        ustreamerConfig: streamConfig(data),
        trackedVersions: data.responseContext?.serviceTrackingParams
          ?.flatMap((service) => service.params || [])
          .filter((param) => param.key === "cver")
          .map((param) => param.value),
      };
    });
  if (!candidates.some(hasFile) && globalThis.ytcfg?.get?.("INNERTUBE_API_KEY")) {
    try {
      const client = {
        clientName: "VISIONOS",
        clientVersion: "1.02",
        deviceMake: "Apple",
        deviceModel: "RealityDevice17,1",
        osName: "visionOS",
        osVersion: "26.5.23O471",
        userAgent:
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
      };
      const key = globalThis.ytcfg.get("INNERTUBE_API_KEY");
      const visitor = globalThis.ytcfg.get("VISITOR_DATA");
      const response = await fetch(
        new URL(
          "/youtubei/v1/player?prettyPrint=false&key=" +
            encodeURIComponent(key),
          location.origin,
        ),
        {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(6500),
          headers: {
            "Content-Type": "application/json",
            "X-YouTube-Client-Name": "101",
            "X-YouTube-Client-Version": client.clientVersion,
            ...(visitor && { "X-Goog-Visitor-Id": visitor }),
          },
          body: JSON.stringify({ context: { client }, videoId: id }),
        },
      );
      const alternate = response.ok && (await response.json());
      if (
        matchesVideo(alternate) &&
        !alternate.videoDetails.isLive &&
        !alternate.streamingData?.licenseInfos?.length &&
        hasFile(alternate)
      ) {
        const sd = alternate.streamingData;
        candidates.push({
          videoDetails: {
            videoId: id,
            title: alternate.videoDetails.title,
            lengthSeconds: alternate.videoDetails.lengthSeconds,
            isLive: false,
          },
          streamingData: {
            formats: (sd.formats || []).map(copy),
            adaptiveFormats: (sd.adaptiveFormats || []).map(copy),
            hlsManifestUrl: sd.hlsManifestUrl,
            dashManifestUrl: sd.dashManifestUrl,
            licenseInfos: [],
          },
        });
      }
    } catch {
      // The observed web player remains available when the alternate client fails.
    }
  }
  const ytcfg = globalThis.ytcfg;
  return {
    candidates,
    playerRequests: performance
      .getEntriesByType("resource")
      .filter(
        (entry) =>
          entry.initiatorType === "fetch" &&
          entry.responseStatus === 200 &&
          entry.name.startsWith("https://") &&
          entry.name.includes(".googlevideo.com/videoplayback?"),
      )
      .slice(-20)
      .reverse()
      .map((entry) => entry.name),
    client: {
      type:
        context?.client?.clientName || ytcfg?.get?.("INNERTUBE_CLIENT_NAME"),
      number: ytcfg?.get?.("INNERTUBE_CONTEXT_CLIENT_NAME"),
      version:
        context?.client?.clientVersion ||
        ytcfg?.get?.("INNERTUBE_CLIENT_VERSION"),
    },
  };
}

// Read JSON data, never execute scripts from a watch page.
function playerData(html) {
  const marker =
    /(?:var\s+ytInitialPlayerResponse\s*=|window\["ytInitialPlayerResponse"\]\s*=)\s*/.exec(
      html,
    );
  if (!marker) throw new Error(t("metadataMissing"));
  const start = marker.index + marker[0].length;
  let depth = 0,
    quoted = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i];
    if (quoted && ch === "\\") {
      i++;
      continue;
    }
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === "{") depth++;
    if (ch === "}" && --depth === 0)
      return JSON.parse(html.slice(start, i + 1));
  }
  throw new Error(t("metadataUnreadable"));
}

export async function watchInfo(videoId, signal) {
  if (!/^[\w-]{11}$/.test(videoId))
    throw new Error(t("checkUrl"));
  const response = await fetch("https://www.youtube.com/watch?v=" + videoId, {
    credentials: "omit",
    cache: "no-store",
    signal,
    redirect: "error",
  });
  if (!response.ok)
    throw new Error(
      t("metadataHttp", response.status),
    );
  const data = playerData(await response.text());
  if (data.playabilityStatus?.status !== "OK")
    throw new Error(
      [t("unplayable"), data.playabilityStatus?.reason].filter(Boolean).join(" "),
    );
  if (
    data.videoDetails?.videoId !== videoId ||
    data.videoDetails.isLive ||
    !(Number(data.videoDetails.lengthSeconds) > 0)
  ) {
    throw new Error(t("knownLength"));
  }
  return data;
}

const webClientNumber = { WEB: 1, MWEB: 2, WEB_REMIX: 67 };

function observedSabrAddress(base, requests) {
  const observedOnly = new Set(["alr", "cpn", "cver", "rn"]);
  const original = base.searchParams;
  for (const value of requests) {
    let address;
    try {
      address = mediaUrl(value);
    } catch {
      continue;
    }
    if (address.origin !== base.origin || address.pathname !== base.pathname)
      continue;
    const candidate = address.searchParams;
    if (!candidate.get("n") || candidate.get("n") === original.get("n"))
      continue;
    if (
      [...candidate.keys()].some(
        (key) => !original.has(key) && !observedOnly.has(key),
      )
    )
      continue;
    if (
      [...original.entries()].some(
        ([key, value]) => key !== "n" && candidate.get(key) !== value,
      )
    )
      continue;
    return address;
  }
  return base;
}

export function sabrSource(data, pageClient = {}, playerRequests = [], poTokens = []) {
  const url = data.streamingData?.serverAbrStreamingUrl;
  if (!url) return {};
  let address;
  try {
    address = mediaUrl(url);
  } catch {
    return { issue: t("segmentAddress") };
  }
  if (address.pathname !== "/videoplayback")
    return { issue: t("segmentAddress") };
  const prepared = observedSabrAddress(address, playerRequests);
  const fromPlayer = prepared !== address;
  address = prepared;
  const requestKey = (value) => {
    try {
      const request = mediaUrl(value);
      if (request.pathname !== "/videoplayback") return null;
      request.searchParams.delete("rn");
      return request.href;
    } catch {
      return null;
    }
  };
  const selectedKey = requestKey(address.href);
  const poToken = poTokens.find(
    (entry) =>
      typeof entry?.token === "string" &&
      /^[A-Za-z0-9_-]{1,5462}$/.test(entry.token) &&
      selectedKey && requestKey(entry.url) === selectedKey,
  )?.token;
  const config =
    data.ustreamerConfig ||
    data.playerConfig?.mediaCommonConfig?.mediaUstreamerRequestConfig
      ?.videoPlaybackUstreamerConfig;
  if (typeof config !== "string" || !/^[A-Za-z0-9_+/-]+=*$/.test(config))
    return { issue: t("segmentConfig") };

  const type = address.searchParams.get("c");
  const pageMatches =
    !type ||
    type === pageClient.type ||
    (Object.hasOwn(webClientNumber, type) &&
      Number(pageClient.number) === webClientNumber[type]);
  const clientName = Object.hasOwn(webClientNumber, type)
    ? webClientNumber[type]
    : pageMatches
      ? Number(pageClient.number)
      : NaN;
  if (!Number.isSafeInteger(clientName) || clientName <= 0)
    return {
      issue: t("clientMissing"),
    };

  const trackedVersions =
    data.trackedVersions ||
    (data.responseContext?.serviceTrackingParams || [])
      .flatMap((service) => service.params || [])
      .filter((param) => param.key === "cver")
      .map((param) => param.value);
  const clientVersion = [
    address.searchParams.get("cver"),
    ...trackedVersions,
    pageMatches && pageClient.version,
  ].find((value) => typeof value === "string" && /^\d+(?:\.\d+)+$/.test(value));
  if (!clientVersion)
    return {
      issue: t("clientVersion"),
    };
  return {
    session: {
      url: address.href,
      config,
      clientName,
      clientVersion,
      ...(poToken && { poToken }),
      ...(fromPlayer && { fromPlayer }),
    },
  };
}
