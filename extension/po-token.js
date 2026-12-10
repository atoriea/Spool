function varint(bytes, start, end) {
  let value = 0;
  let scale = 1;
  for (let at = start; at < end && at < start + 10; at++) {
    const byte = bytes[at];
    value += (byte & 127) * scale;
    if (!Number.isSafeInteger(value)) return null;
    if (!(byte & 128)) return { value, next: at + 1 };
    scale *= 128;
  }
  return null;
}

function bytesField(bytes, start, end, wanted) {
  let at = start;
  while (at < end) {
    const tag = varint(bytes, at, end);
    if (!tag || !tag.value) return null;
    at = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value % 8;
    if (wire === 2) {
      const length = varint(bytes, at, end);
      if (!length || length.value > end - length.next) return null;
      at = length.next;
      if (field === wanted) return bytes.subarray(at, at + length.value);
      at += length.value;
    } else if (wire === 0) {
      const value = varint(bytes, at, end);
      if (!value) return null;
      at = value.next;
    } else if (wire === 1 || wire === 5) {
      at += wire === 1 ? 8 : 4;
      if (at > end) return null;
    } else {
      return null;
    }
  }
  return null;
}

// SABR request field 19 is StreamerContext; its field 2 is the PO token.
// Read only that value from a native player request, never the whole body.
export function poTokenFromSabrBody(raw) {
  if (!Array.isArray(raw) || !raw.length) return null;
  let size = 0;
  const chunks = [];
  for (const part of raw) {
    if (!(part?.bytes instanceof ArrayBuffer)) return null;
    const bytes = new Uint8Array(part.bytes);
    size += bytes.length;
    if (size > 256 * 1024) return null;
    chunks.push(bytes);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.length;
  }
  const context = bytesField(body, 0, body.length, 19);
  const token = context && bytesField(context, 0, context.length, 2);
  if (!token?.length || token.length > 4096) return null;
  return btoa(String.fromCharCode(...token))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
