import { describe, expect, it } from "vitest";
import { parseVideoUrl, videoWatchUrl } from "./video-url";

describe("parseVideoUrl", () => {
  it("reads the common YouTube address shapes", () => {
    const yt = { provider: "YOUTUBE", videoRef: "x1SgmFa0r04" };
    expect(parseVideoUrl("https://www.youtube.com/watch?v=x1SgmFa0r04&t=30s")).toEqual(yt);
    expect(parseVideoUrl("https://youtu.be/x1SgmFa0r04?si=abc")).toEqual(yt);
    expect(parseVideoUrl("youtube.com/embed/x1SgmFa0r04")).toEqual(yt);
    expect(parseVideoUrl("https://m.youtube.com/shorts/x1SgmFa0r04")).toEqual(yt);
    expect(parseVideoUrl(" x1SgmFa0r04 ")).toEqual(yt);
  });

  it("reads Vimeo addresses, keeping the hash of unlisted videos", () => {
    expect(parseVideoUrl("https://vimeo.com/76979871")).toEqual({ provider: "VIMEO", videoRef: "76979871" });
    expect(parseVideoUrl("https://player.vimeo.com/video/76979871?h=ab12cd34")).toEqual({
      provider: "VIMEO",
      videoRef: "https://vimeo.com/76979871/ab12cd34",
    });
    expect(parseVideoUrl("https://vimeo.com/76979871/ab12cd34")).toEqual({
      provider: "VIMEO",
      videoRef: "https://vimeo.com/76979871/ab12cd34",
    });
  });

  it("refuses everything else", () => {
    for (const bad of [
      "",
      "hello",
      "https://example.com/watch?v=x1SgmFa0r04",
      "https://youtube.com/watch?v=short",
      "https://vimeo.com/channels/staffpicks",
      "https://evilyoutube.com/watch?v=x1SgmFa0r04",
      "javascript:alert(1)",
    ]) {
      expect(parseVideoUrl(bad)).toBeNull();
    }
  });

  it("builds a watch link", () => {
    expect(videoWatchUrl({ provider: "YOUTUBE", videoRef: "x1SgmFa0r04" })).toBe(
      "https://www.youtube.com/watch?v=x1SgmFa0r04",
    );
    expect(videoWatchUrl({ provider: "VIMEO", videoRef: "76979871" })).toBe("https://vimeo.com/76979871");
  });
});
