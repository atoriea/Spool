import { t } from "./i18n.js";
import { sabrSource, watchInfo } from "./source.js";
import {
  planFileTransfer,
  planPlaylistTransfer,
  downloadTracks,
} from "./transfer.js";
import { downloadSabr } from "./sabr.js";

export async function prepareDownload(job, tab, signal) {
  let issue;
  async function select(candidates, client, playerRequests, poTokens) {
    signal.throwIfAborted();
    const matching = candidates.filter(
      (data) => data.videoDetails?.videoId === job.videoId,
    );
    if (
      matching.some(
        (data) =>
          data.videoDetails.isLive || data.streamingData?.licenseInfos?.length,
      )
    )
      throw new Error(t("restricted"));

    for (const data of matching) {
      const tracks = planFileTransfer(data, job);
      if (tracks) return { type: "files", details: data.videoDetails, tracks };
    }
    for (const data of matching) {
      signal.throwIfAborted();
      const tracks = await planPlaylistTransfer(data, job, signal);
      if (tracks) return { type: "files", details: data.videoDetails, tracks };
    }

    let sabrPlan;
    for (const data of matching) {
      const sabr = sabrSource(data, client, playerRequests, poTokens);
      if (
        sabr.session &&
        (!sabrPlan || (!sabrPlan.session.fromPlayer && sabr.session.fromPlayer))
      ) {
        sabrPlan = {
          type: "sabr",
          details: data.videoDetails,
          session: sabr.session,
          formats: data.streamingData?.adaptiveFormats || [],
        };
      }
      issue ||= sabr.issue;
    }
    return sabrPlan;
  }

  const fromTab = await select(
    tab?.candidates || [],
    tab?.client,
    tab?.playerRequests,
    tab?.poTokens,
  );
  if (fromTab) return fromTab;
  const publicPage = await watchInfo(
    job.videoId,
    AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  );
  const fromPage = await select([publicPage]);
  if (fromPage) return fromPage;
  throw new Error(
    issue ||
      t("noSources"),
  );
}

export function download(plan, job, dir, signal, update, fetchInTab) {
  if (plan.type === "sabr")
    return downloadSabr(plan, job, dir, signal, update, fetchInTab);
  return downloadTracks(plan.tracks, dir, signal, update);
}
