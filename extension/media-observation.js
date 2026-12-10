import { mediaUrl } from "./source.js";
import { poTokenFromSabrBody } from "./po-token.js";

const requestsByTab = new Map();
const tokensByTab = new Map();
const pendingTokens = new Map();
const videoOrigins = new Set([
  "https://www.youtube.com",
  "https://m.youtube.com",
  "https://music.youtube.com",
]);

export function mediaRequestKey(value) {
  let url;
  try {
    url = mediaUrl(value);
  } catch {
    return null;
  }
  if (url.pathname !== "/videoplayback") return null;
  url.searchParams.delete("rn");
  return url.href;
}

function nativeRequest({ initiator, tabId, method }) {
  return tabId >= 0 && method === "POST" && videoOrigins.has(initiator);
}

const filter = { urls: ["https://*.googlevideo.com/videoplayback*"] };

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (!nativeRequest(details)) return;
    const token = poTokenFromSabrBody(details.requestBody?.raw);
    if (!token) return;
    pendingTokens.set(details.requestId, {
      tabId: details.tabId,
      url: details.url,
      token,
    });
    if (pendingTokens.size > 100)
      pendingTokens.delete(pendingTokens.keys().next().value);
  },
  filter,
  ["requestBody"],
);

chrome.webRequest.onCompleted.addListener(
  (details) => {
    const { initiator, tabId, method, statusCode, url, requestId } = details;
    const pending = pendingTokens.get(requestId);
    pendingTokens.delete(requestId);
    if (
      !nativeRequest({ initiator, tabId, method }) ||
      statusCode !== 200 ||
      !mediaRequestKey(url)
    )
      return;
    const last = requestsByTab.get(tabId) || [];
    requestsByTab.delete(tabId);
    requestsByTab.set(
      tabId,
      [url, ...last.filter((value) => value !== url)].slice(0, 16),
    );
    if (requestsByTab.size > 40)
      requestsByTab.delete(requestsByTab.keys().next().value);
    if (pending?.tabId !== tabId || pending.url !== url) return;
    const lastTokens = tokensByTab.get(tabId) || [];
    tokensByTab.delete(tabId);
    tokensByTab.set(
      tabId,
      [
        { url, token: pending.token, seenAt: Date.now() },
        ...lastTokens.filter((entry) => entry.url !== url),
      ].slice(0, 16),
    );
    if (tokensByTab.size > 40)
      tokensByTab.delete(tokensByTab.keys().next().value);
  },
  filter,
);

chrome.webRequest.onErrorOccurred.addListener(
  ({ requestId }) => pendingTokens.delete(requestId),
  filter,
);

function forgetTab(tabId) {
  requestsByTab.delete(tabId);
  tokensByTab.delete(tabId);
  for (const [requestId, pending] of pendingTokens)
    if (pending.tabId === tabId) pendingTokens.delete(requestId);
}

chrome.tabs.onRemoved.addListener(forgetTab);

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url) forgetTab(tabId);
});

export function observedMedia(tabId) {
  return requestsByTab.get(tabId) || [];
}

export function observedPoTokens(tabId) {
  const now = Date.now();
  return (tokensByTab.get(tabId) || [])
    .filter((entry) => now - entry.seenAt < 5 * 60 * 1000)
    .map(({ url, token }) => ({ url, token }));
}
