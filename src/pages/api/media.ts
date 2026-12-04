// Pictures for newsletters. Emails need pictures at a public web address; this serves a resized JPEG
// of a site picture (src/assets/…, public/…) or of one uploaded in the panel. Cached by Vercel's CDN.
import type { APIRoute } from 'astro';
import { readForPanel } from '../../admin/server/files';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const path = url.searchParams.get('p') ?? '';
  const w = Math.min(1600, Math.max(200, Number(url.searchParams.get('w')) || 1200));
  // Only pictures: never JSON, PDFs or other repository files.
  if (!/\.(jpe?g|png|webp|avif)$/i.test(path)) return new Response('Not found', { status: 404 });
  const f = await readForPanel(path, w).catch(() => null);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(f.data), {
    headers: {
      'Content-Type': f.mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Robots-Tag': 'noindex',
    },
  });
};
