export type VideoRef = { provider: "YOUTUBE" | "VIMEO"; videoRef: string };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * Reads a pasted YouTube or Vimeo address. Returns null for anything else.
 * A Vimeo reference is the numeric ID, or the full address for unlisted videos (they carry a
 * private hash the player needs).
 */
export function parseVideoUrl(input: string): VideoRef | null {
  const text = input.trim();
  if (YOUTUBE_ID.test(text)) return { provider: "YOUTUBE", videoRef: text };
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return YOUTUBE_ID.test(parts[0] ?? "") ? { provider: "YOUTUBE", videoRef: parts[0] } : null;
  }
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    const id =
      parts[0] === "watch"
        ? url.searchParams.get("v")
        : ["embed", "shorts", "live", "v"].includes(parts[0] ?? "")
          ? parts[1]
          : null;
    return id && YOUTUBE_ID.test(id) ? { provider: "YOUTUBE", videoRef: id } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const rest = parts[0] === "video" ? parts.slice(1) : parts;
    // vimeo.com/123456789 or vimeo.com/123456789/abcdef1234 (unlisted)
    if (!/^\d+$/.test(rest[0] ?? "")) return null;
    const hash = rest[1] ?? url.searchParams.get("h");
    if (hash && /^[a-f0-9]+$/i.test(hash)) {
      return { provider: "VIMEO", videoRef: `https://vimeo.com/${rest[0]}/${hash}` };
    }
    return { provider: "VIMEO", videoRef: rest[0] };
  }
  return null;
}

/** A link a person can open to watch the source video. */
export function videoWatchUrl(ref: VideoRef): string {
  if (ref.provider === "YOUTUBE") return `https://www.youtube.com/watch?v=${ref.videoRef}`;
  return ref.videoRef.startsWith("https://") ? ref.videoRef : `https://vimeo.com/${ref.videoRef}`;
}
