/**
 * A post's attachments, in the order they publish.
 * One place for "is this a video" and "what does this post carry", so the
 * cards, the post page and the viewer all agree.
 */

export interface MediaItem {
  url: string;
  alt?: string | null;
}

/** The parts of a post row this file reads. Any post query that selects them fits. */
export interface PostWithMedia {
  creative_url?: string | null;
  post_images?: { url: string; position?: number | null; alt_text?: string | null }[] | null;
}

const VIDEO_EXT = /\.(mp4|webm|mov|m4v)$/i;

/** True for a video file, whatever query string or fragment follows the name. */
export function isVideoUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return VIDEO_EXT.test(url.split(/[?#]/)[0]);
}

/**
 * Every attachment on a post, sorted by position (a cover at -1 comes first).
 * Falls back to the legacy single creative_url when the post has no post_images.
 */
export function getPostMedia(post: PostWithMedia | null | undefined): MediaItem[] {
  const images = post?.post_images;
  if (Array.isArray(images) && images.length) {
    return [...images]
      .filter((img) => !!img?.url)
      .sort((x, y) => (x.position ?? 0) - (y.position ?? 0))
      .map((img) => ({ url: img.url, alt: img.alt_text ?? null }));
  }
  return post?.creative_url ? [{ url: post.creative_url }] : [];
}
