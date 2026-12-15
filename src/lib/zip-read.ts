// Reads a few named text files out of a zip archive. Used for H5P files, which are zip folders.
// Runs in the browser and in Node (both have DecompressionStream), so the browser can pull two
// small JSON files out of a large archive and send only those. Framework-free and unit tested.

export type ZipResult = { ok: true; files: Map<string, string> } | { ok: false; error: string };

const fail = (error: string): ZipResult => ({ ok: false, error });
const NOT_ZIP = "This file is not a readable H5P package. Download it from H5P again.";

async function inflate(data: Uint8Array, limit: number): Promise<Uint8Array | null> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    // A small archive can unpack to gigabytes. Stop as soon as it passes the limit.
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/**
 * Returns the text of each wanted file that the archive holds. `limit` caps the unpacked size of
 * one file in bytes. Files that are not asked for are never unpacked.
 */
export async function readZipText(bytes: Uint8Array, wanted: string[], limit: number): Promise<ZipResult> {
  if (typeof DecompressionStream === "undefined") {
    return fail("This browser is too old to open H5P files. Update it, then try again.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The directory sits at the end, after an optional comment of up to 65,535 bytes.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return fail(NOT_ZIP);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) {
    return fail("This H5P file is too large to read here (over 4 GB or 65,000 files).");
  }

  const files = new Map<string, string>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return fail(NOT_ZIP);
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (!wanted.includes(name) || files.has(name)) continue;

    if (size > limit || (method === 0 && packed > limit))
      return fail(`The file ${name} inside this package is too large to import.`);
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) return fail(NOT_ZIP);
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    if (start + packed > bytes.length) return fail(NOT_ZIP);
    const data = bytes.subarray(start, start + packed);
    let plain: Uint8Array | null;
    if (method === 0) plain = data;
    else if (method === 8) {
      try {
        plain = await inflate(data, limit);
      } catch {
        return fail(NOT_ZIP);
      }
      if (!plain) return fail(`The file ${name} inside this package is too large to import.`);
    } else return fail(NOT_ZIP);
    files.set(name, decoder.decode(plain));
  }
  return { ok: true, files };
}

/** True when the bytes start like a zip archive. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}
