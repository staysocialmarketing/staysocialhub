import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import MediaThumb, { PostThumb } from "@/components/MediaThumb";

describe("MediaThumb", () => {
  it("draws a video as a frame from itself with a play mark, never as an image", () => {
    const { container } = render(<MediaThumb url="https://x.co/reel.mp4" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("video")?.getAttribute("src")).toBe("https://x.co/reel.mp4#t=0.5");
    expect(screen.getByText("Video")).toBeInTheDocument();
  });

  it("draws a picture plainly", () => {
    const { container } = render(<MediaThumb url="https://x.co/a.jpg" alt="A" />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://x.co/a.jpg");
    expect(screen.queryByText("Video")).toBeNull();
  });
});

describe("PostThumb", () => {
  it("marks a reel as a video even when its cover picture comes first", () => {
    const post = {
      post_images: [
        { url: "https://x.co/reel.mp4", position: 0 },
        { url: "https://x.co/cover.jpg", position: -1 },
      ],
    };
    const { container } = render(<PostThumb post={post} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe("https://x.co/cover.jpg");
    expect(screen.getByText("Video")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("shows a video-only post with no screenshot uploaded", () => {
    const { container } = render(<PostThumb post={{ post_images: [{ url: "https://x.co/reel.mov", position: 0 }] }} />);
    expect(container.querySelector("video")).not.toBeNull();
    expect(screen.getByText("Video")).toBeInTheDocument();
    expect(screen.queryByText("1")).toBeNull();
  });

  it("renders nothing for a post with no attachments", () => {
    const { container } = render(<PostThumb post={{ post_images: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
