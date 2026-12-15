import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ImageLightbox from "@/components/ImageLightbox";

const items = [
  { url: "https://x.co/cover.jpg", alt: "Cover" },
  { url: "https://x.co/reel.mp4", alt: "Reel" },
  { url: "https://x.co/slide-3.jpg", alt: "Slide three" },
];

const stageImage = () => document.querySelector("img[draggable='false']") as HTMLImageElement | null;
const stageVideo = () => document.querySelector("video[controls]") as HTMLVideoElement | null;

describe("ImageLightbox", () => {
  it("opens on the attachment that was clicked", () => {
    render(<ImageLightbox open onOpenChange={() => {}} items={items} startIndex={2} />);
    expect(stageImage()?.src).toBe("https://x.co/slide-3.jpg");
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Next attachment")).toBeDisabled();
  });

  it("moves with the arrows and reports where it is", () => {
    const onIndexChange = vi.fn();
    render(<ImageLightbox open onOpenChange={() => {}} items={items} onIndexChange={onIndexChange} />);
    expect(screen.getByLabelText("Previous attachment")).toBeDisabled();
    fireEvent.click(screen.getByLabelText("Next attachment"));
    expect(stageVideo()?.src).toBe("https://x.co/reel.mp4");
    expect(onIndexChange).toHaveBeenLastCalledWith(1);
    fireEvent.click(screen.getByLabelText("Next attachment"));
    expect(stageImage()?.src).toBe("https://x.co/slide-3.jpg");
    fireEvent.click(screen.getByLabelText("Previous attachment"));
    expect(stageVideo()).not.toBeNull();
  });

  it("moves with the arrow keys and stops at both ends", () => {
    render(<ImageLightbox open onOpenChange={() => {}} items={items} />);
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    expect(screen.getByText("3 / 3")).toBeInTheDocument();
  });

  it("jumps straight to a thumbnail", () => {
    render(<ImageLightbox open onOpenChange={() => {}} items={items} />);
    fireEvent.click(screen.getByLabelText("Show attachment 3 of 3"));
    expect(stageImage()?.src).toBe("https://x.co/slide-3.jpg");
  });

  it("shows one attachment with no arrows, as before", () => {
    render(<ImageLightbox open onOpenChange={() => {}} imageUrl="https://x.co/one.jpg" />);
    expect(screen.queryByLabelText("Next attachment")).toBeNull();
    expect(document.querySelector("img")?.getAttribute("src")).toBe("https://x.co/one.jpg");
  });
});
