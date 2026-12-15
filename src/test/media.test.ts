import { describe, it, expect } from "vitest";
import { getPostMedia, isVideoUrl } from "@/lib/media";

describe("isVideoUrl", () => {
  it("spots video files, with or without a query string", () => {
    expect(isVideoUrl("https://x.co/a/reel.mp4")).toBe(true);
    expect(isVideoUrl("https://x.co/a/reel.MOV?t=123")).toBe(true);
    expect(isVideoUrl("https://x.co/a/reel.webm#t=0.1")).toBe(true);
  });
  it("leaves pictures and empty values alone", () => {
    expect(isVideoUrl("https://x.co/a/cover.jpg")).toBe(false);
    expect(isVideoUrl("https://x.co/a/mp4-explainer.png")).toBe(false);
    expect(isVideoUrl(null)).toBe(false);
    expect(isVideoUrl(undefined)).toBe(false);
  });
});

describe("getPostMedia", () => {
  it("sorts by position, so a cover at -1 comes before its video", () => {
    const post = {
      creative_url: "https://x.co/legacy.jpg",
      post_images: [
        { url: "https://x.co/reel.mp4", position: 0 },
        { url: "https://x.co/slide-2.jpg", position: 1, alt_text: "Slide two" },
        { url: "https://x.co/cover.jpg", position: -1 },
      ],
    };
    expect(getPostMedia(post).map((m) => m.url)).toEqual([
      "https://x.co/cover.jpg",
      "https://x.co/reel.mp4",
      "https://x.co/slide-2.jpg",
    ]);
    expect(getPostMedia(post)[2].alt).toBe("Slide two");
  });
  it("falls back to the legacy single image", () => {
    expect(getPostMedia({ creative_url: "https://x.co/legacy.jpg", post_images: [] })).toEqual([
      { url: "https://x.co/legacy.jpg" },
    ]);
  });
  it("returns nothing for a post with no attachments", () => {
    expect(getPostMedia({ post_images: [] })).toEqual([]);
    expect(getPostMedia(null)).toEqual([]);
  });
});
