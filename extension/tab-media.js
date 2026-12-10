// Serialized into the current YouTube tab. Keep the browser's own request origin.
export async function requestMediaPart(id, href, body) {
  const current = new URL(location.href);
  if (
    ![
      "https://www.youtube.com",
      "https://m.youtube.com",
      "https://music.youtube.com",
    ].includes(current.origin)
  )
    return { error: "youtubeTabOnly" };
  const currentId =
    current.searchParams.get("v") ||
    /^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/.exec(current.pathname)?.[1];
  if (currentId !== id)
    return { error: "tabChanged" };

  const address = new URL(href);
  if (
    address.protocol !== "https:" ||
    !address.hostname.endsWith(".googlevideo.com") ||
    address.port ||
    address.username ||
    address.password ||
    address.pathname !== "/videoplayback"
  )
    return { error: "segmentAddress" };
  const response = await fetch(address, {
    method: "POST",
    body: Uint8Array.fromBase64(body),
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(16000),
  });
  const contentType = response.headers.get("Content-Type") || "";
  if (!response.ok || contentType !== "application/vnd.yt-ump") {
    await response.body?.cancel();
    return { status: response.status, contentType };
  }
  const cap = 24 * 1024 * 1024;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > cap)
        return {
          error: "segmentTooLarge",
        };
      chunks.push(value);
    }
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    return { status: response.status, contentType, body: bytes.toBase64() };
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
