const OFFSCREEN = chrome.runtime.getURL("media.html");

export async function hasMediaDocument() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [OFFSCREEN],
  });
  return contexts.length > 0;
}

export async function prepareMediaDocument() {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!await hasMediaDocument()) {
      await chrome.offscreen.createDocument({
        url: "media.html",
        reasons: ["BLOBS", "WORKERS"],
        justification: "Export video and audio tracks to local files.",
      });
    }
    // A loaded document can briefly lack its module's message listener.
    for (let check = 0; check < 5; check++) {
      const media = await chrome.runtime.sendMessage({ to: "media", cmd: "ready" }).catch(() => null);
      if (media?.ready) return true;
      if (check < 4) await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (attempt === 0 && await hasMediaDocument()) await chrome.offscreen.closeDocument();
  }
  return false;
}
