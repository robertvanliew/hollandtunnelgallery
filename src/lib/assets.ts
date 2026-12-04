// Image paths in the editable data files (src/data/**) are either a path under src/assets
// ("rent/room-beams.jpg"), optimized at build time with <Picture>, or a /public path
// ("/img/paulien-lethen-portrait.webp"), served as is with a plain <img>. asset() turns one into the
// other: ImageMetadata for src/assets files, the string unchanged for /public files.
import type { ImageMetadata } from 'astro';
import type { ImageValue } from './fields';

const FILES = import.meta.glob<ImageMetadata>('../assets/**/*.{jpg,jpeg,png,webp,avif,gif,JPG,JPEG,PNG,WEBP}', {
  eager: true,
  import: 'default',
});

/** True for a path served from /public as is. */
export const isPublicPath = (src: string) => src.startsWith('/');

export function asset(src: string): ImageMetadata | string {
  if (isPublicPath(src)) return src;
  const key = `../assets/${src.replace(/^\.?\/*(src\/)?assets\//, '').replace(/^\/+/, '')}`;
  const found = FILES[key];
  if (!found) {
    throw new Error(
      `Image not found: "${src}". Paths in src/data must point to a file under src/assets (e.g. "rent/room-beams.jpg") or start with "/" for a file in /public.`,
    );
  }
  return found;
}

/** asset() for paths that must be optimized images (src/assets), e.g. where only <Picture> fits. */
export function assetImage(src: string): ImageMetadata {
  const a = asset(src);
  if (typeof a === 'string') throw new Error(`Image "${src}" must be a file under src/assets, not a /public path.`);
  return a;
}

/** An ImageValue resolved for rendering. */
export function resolveImage(img: ImageValue) {
  return { ...img, image: asset(img.src) };
}

/** Width and height of a /public image, read at build time (for <img width height>, so the page
 *  doesn't jump while it loads). Null if the file can't be read. */
export async function publicImageSize(src: string): Promise<{ width: number; height: number } | null> {
  if (!isPublicPath(src)) return null;
  try {
    const { default: sharp } = await import('sharp');
    const path = await import('node:path');
    const meta = await sharp(path.join(process.cwd(), 'public', decodeURIComponent(src.split('?')[0]))).metadata();
    return meta.width && meta.height ? { width: meta.width, height: meta.height } : null;
  } catch {
    return null;
  }
}
