import { useEffect, useRef, useState } from "react";
import { Layers, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { getPostMedia, isVideoUrl, type PostWithMedia } from "@/lib/media";

interface MediaThumbProps {
  url: string;
  alt?: string | null;
  /** Classes for the img or video element itself. */
  className?: string;
  /**
   * Classes for a wrapper drawn around the preview. Give this when the caller has
   * no positioned box of its own; without it the parent must be `relative`.
   */
  box?: string;
  /** Total attachments on the post. Shows a small count chip when above one. */
  count?: number;
  /** The post carries a video somewhere, even if this first attachment is a still. */
  hasVideo?: boolean;
  /** Smaller play mark and no count chip, for list rows and thumbnail strips. */
  small?: boolean;
}

/** How far into a video the preview frame is taken, past any fade-in from black. */
const FRAME_AT_SECONDS = 0.5;

/**
 * A frame from the video itself, loaded only once the tile is near the screen.
 * A dark tile sits behind it, so a video that is slow, or will not load at all,
 * still reads as a video instead of a blank or broken picture.
 */
function VideoFrame({ url, alt, className }: { url: string; alt?: string | null; className?: string }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  return (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-zinc-700 to-zinc-900"
      />
      <video
        ref={ref}
        src={near ? `${url}#t=${FRAME_AT_SECONDS}` : undefined}
        muted
        playsInline
        preload="metadata"
        tabIndex={-1}
        aria-label={alt || "Video"}
        onLoadedMetadata={() => setReady(true)}
        className={cn("pointer-events-none relative transition-opacity duration-200", className, !ready && "opacity-0")}
      />
    </>
  );
}

/**
 * A still preview of one attachment. A video shows a frame from itself with a
 * play mark on top, so nobody has to upload a screenshot for it to be seen.
 */
export default function MediaThumb({ url, alt, className, box, count, hasVideo, small }: MediaThumbProps) {
  const video = isVideoUrl(url);
  const body = (
    <>
      {video ? (
        <VideoFrame url={url} alt={alt} className={className} />
      ) : (
        <img src={url} alt={alt ?? ""} className={className} />
      )}
      {(video || (hasVideo && small)) && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span
            className={cn(
              "flex items-center justify-center rounded-full bg-black/60 text-white ring-1 ring-white/30",
              small ? "h-5 w-5" : "h-10 w-10",
            )}
          >
            <Play className={cn("fill-current", small ? "h-2.5 w-2.5" : "h-4 w-4")} />
          </span>
          <span className="sr-only">Video</span>
        </span>
      )}
      {/* A cover picture with a video behind it: mark it in the corner, so the cover's own words stay readable. */}
      {!video && hasVideo && !small && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
          <Play className="h-2.5 w-2.5 fill-current" />
          Video
        </span>
      )}
      {!small && !!count && count > 1 && (
        <span className="pointer-events-none absolute top-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-medium text-white">
          <Layers className="h-3 w-3" />
          {count}
        </span>
      )}
    </>
  );
  return box ? <span className={cn("relative block overflow-hidden", box)}>{body}</span> : body;
}

interface PostThumbProps extends Pick<MediaThumbProps, "className" | "box" | "small"> {
  post: PostWithMedia | null | undefined;
  alt?: string | null;
}

/**
 * The preview for a whole post: its first attachment, a play mark if any
 * attachment is a video, and a count when there is more than one.
 * Renders nothing for a post with no attachments.
 */
export function PostThumb({ post, alt, className, box, small }: PostThumbProps) {
  const media = getPostMedia(post);
  if (!media.length) return null;
  return (
    <MediaThumb
      url={media[0].url}
      alt={alt ?? media[0].alt}
      className={className}
      box={box}
      small={small}
      count={media.length}
      hasVideo={media.some((m) => isVideoUrl(m.url))}
    />
  );
}
