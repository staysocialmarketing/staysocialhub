import { Layers, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { isVideoUrl } from "@/lib/media";

interface MediaThumbProps {
  url: string;
  alt?: string | null;
  /** Classes for the img or video element itself. */
  className?: string;
  /** Total attachments on the post. Shows a small count chip when above one. */
  count?: number;
  /** Smaller play mark and chip, for the strip of thumbnails in the viewer. */
  small?: boolean;
}

/**
 * A still preview of one attachment. A video shows its first frame with a play
 * mark instead of a broken image. Give the parent `relative` so the marks sit on it.
 */
export default function MediaThumb({ url, alt, className, count, small }: MediaThumbProps) {
  const video = isVideoUrl(url);
  return (
    <>
      {video ? (
        <video
          src={`${url}#t=0.1`}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-label={alt || "Video"}
          className={cn("pointer-events-none", className)}
        />
      ) : (
        <img src={url} alt={alt ?? ""} className={className} />
      )}
      {video && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span
            className={cn(
              "flex items-center justify-center rounded-full bg-black/60 text-white",
              small ? "h-5 w-5" : "h-10 w-10",
            )}
          >
            <Play className={cn("fill-current", small ? "h-2.5 w-2.5" : "h-4 w-4")} />
          </span>
        </span>
      )}
      {!!count && count > 1 && (
        <span className="pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
          <Layers className="h-3 w-3" />
          {count}
        </span>
      )}
    </>
  );
}
