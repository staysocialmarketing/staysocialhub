import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ChevronLeft, ChevronRight, Image as ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isVideoUrl, type MediaItem } from "@/lib/media";
import MediaThumb from "@/components/MediaThumb";

interface ImageLightboxProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** One picture or video. Kept for callers that only ever have one. */
  imageUrl?: string | null;
  imageAlt?: string;
  /** Every attachment on the post, in order. Turns the viewer into a slider. */
  items?: MediaItem[];
  /** Which attachment to open on. */
  startIndex?: number;
  /** Tells the page which attachment is showing, so it can stay in step. */
  onIndexChange?: (index: number) => void;
  title?: string;
  children?: React.ReactNode;
}

const SWIPE_PX = 50;

/**
 * Full-size viewer for a post's attachments. With more than one, it is a slider:
 * arrows on screen, left and right arrow keys, a swipe on a phone, and a strip of
 * thumbnails to jump straight to any one. Videos play in place.
 */
export default function ImageLightbox({
  open, onOpenChange, imageUrl, imageAlt = "", items, startIndex = 0, onIndexChange, title, children,
}: ImageLightboxProps) {
  const list: MediaItem[] = items?.length ? items : imageUrl ? [{ url: imageUrl, alt: imageAlt }] : [];
  const count = list.length;
  const many = count > 1;

  const [index, setIndex] = useState(0);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const activeThumb = useRef<HTMLButtonElement | null>(null);

  // Each time the viewer opens, start on the attachment that was clicked.
  useEffect(() => {
    if (open) setIndex(Math.min(Math.max(startIndex, 0), Math.max(count - 1, 0)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startIndex]);

  const current = Math.min(index, Math.max(count - 1, 0));
  const item = list[current];

  const go = (next: number) => {
    const clamped = Math.min(Math.max(next, 0), count - 1);
    if (clamped === current) return;
    setIndex(clamped);
    onIndexChange?.(clamped);
  };

  // Keep the lit thumbnail in view on long carousels.
  useEffect(() => {
    if (open && many) activeThumb.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [open, many, current]);

  // Load the neighbours ahead of the click, so the next picture is there at once.
  const prevUrl = list[current - 1]?.url;
  const nextUrl = list[current + 1]?.url;
  useEffect(() => {
    if (!open) return;
    [prevUrl, nextUrl].forEach((u) => {
      if (u && !isVideoUrl(u)) new Image().src = u;
    });
  }, [open, prevUrl, nextUrl]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!many) return;
    // A focused video keeps its own arrow keys (seek back and forward).
    if ((e.target as HTMLElement).tagName === "VIDEO") return;
    if (e.key === "ArrowLeft") { e.preventDefault(); go(current - 1); }
    if (e.key === "ArrowRight") { e.preventDefault(); go(current + 1); }
  };

  const arrowClass =
    "absolute top-1/2 -translate-y-1/2 h-11 w-11 rounded-full bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-sm flex items-center justify-center transition-colors hover:bg-white/30 disabled:opacity-25 disabled:hover:bg-white/15 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-5xl bg-black/95 border-0 p-2 gap-2 [&>button:last-child]:text-white [&>button:last-child]:bg-white/15 [&>button:last-child]:opacity-100 [&>button:last-child]:hover:bg-white/30"
        onKeyDown={onKeyDown}
      >
        <DialogTitle className={title ? "text-white px-2 pt-2 pr-12" : "sr-only"}>
          {title ?? "Post attachments"}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {many
            ? `Attachment ${current + 1} of ${count}. Use the arrows, the arrow keys or a swipe to move between them.`
            : "Full size view."}
        </DialogDescription>

        {item ? (
          <div
            className={cn(
              "relative flex items-center justify-center select-none",
              // A fixed stage keeps the arrows in one place while the pictures change shape.
              many && "h-[70vh]",
            )}
            onTouchStart={(e) => {
              touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchEnd={(e) => {
              const start = touchStart.current;
              touchStart.current = null;
              if (!start || !many) return;
              const dx = e.changedTouches[0].clientX - start.x;
              const dy = e.changedTouches[0].clientY - start.y;
              if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy)) return;
              go(dx < 0 ? current + 1 : current - 1);
            }}
          >
            {isVideoUrl(item.url) ? (
              <video
                key={item.url}
                src={item.url}
                controls
                playsInline
                className={cn("rounded-lg", many ? "max-h-full max-w-full" : "w-full max-h-[85vh]")}
              />
            ) : (
              <img
                key={item.url}
                src={item.url}
                alt={item.alt ?? ""}
                draggable={false}
                className={cn("rounded-lg object-contain", many ? "max-h-full max-w-full" : "w-full max-h-[85vh]")}
              />
            )}

            {many && (
              <>
                <button
                  type="button"
                  onClick={() => go(current - 1)}
                  disabled={current === 0}
                  aria-label="Previous attachment"
                  className={cn(arrowClass, "left-2")}
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  type="button"
                  onClick={() => go(current + 1)}
                  disabled={current === count - 1}
                  aria-label="Next attachment"
                  className={cn(arrowClass, "right-2")}
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
                <span
                  aria-hidden="true"
                  className="absolute top-2 left-2 text-xs bg-black/60 text-white px-2 py-0.5 rounded-full tabular-nums"
                >
                  {current + 1} / {count}
                </span>
              </>
            )}
          </div>
        ) : (
          <div className="aspect-video flex items-center justify-center">
            <ImageIcon className="h-12 w-12 text-white/20" />
          </div>
        )}

        {many && (
          <div className="flex gap-1.5 overflow-x-auto px-1 pb-1">
            {list.map((m, i) => (
              <button
                key={`${m.url}-${i}`}
                ref={i === current ? activeThumb : undefined}
                type="button"
                onClick={() => go(i)}
                aria-label={`Show attachment ${i + 1} of ${count}`}
                aria-current={i === current ? "true" : undefined}
                className={cn(
                  "relative h-14 w-14 shrink-0 overflow-hidden rounded-md bg-white/5 transition-opacity first:ml-auto last:mr-auto -outline-offset-2 outline-white focus-visible:outline focus-visible:outline-2",
                  i === current ? "outline outline-2 opacity-100" : "opacity-50 hover:opacity-90 focus-visible:opacity-100",
                )}
              >
                <MediaThumb url={m.url} alt="" small className="h-full w-full object-cover" />
              </button>
            ))}
          </div>
        )}

        {children}
      </DialogContent>
    </Dialog>
  );
}
