// Uploaded pictures and PDFs. Pictures are resized (longest side 2400 px, which is more than the site
// ever shows; the build makes the smaller sizes) and compressed; phone photos are turned the right way
// up. They wait in the database until the item that uses them is published, then go into the
// repository with it.
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { one, q } from './db';
import { isLocal, readFile } from './repo';
import { UserError } from './content';

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024; // before resizing (the browser shrinks first; this is a backstop)
export const MAX_PDF_BYTES = 4 * 1024 * 1024; // Vercel request limit is ~4.5 MB
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']);
const FOLDERS = new Set(['shows', 'pages', 'rent', 'home', 'history', 'newsletter']);

const slug = (s: string) =>
  s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'image';

export async function saveImage(file: File, folder: string, nameHint: string, who: string) {
  if (!FOLDERS.has(folder)) folder = 'pages';
  if (!IMAGE_TYPES.has(file.type)) throw new UserError('Please choose a photo (JPG, PNG or WebP).', 415);
  if (file.size > MAX_IMAGE_BYTES) throw new UserError('That picture is too large. Please choose one under 15 MB.', 413);
  let img = sharp(Buffer.from(await file.arrayBuffer()), { failOn: 'error' }).rotate();
  const meta = await img.metadata().catch(() => null);
  if (!meta?.width) throw new UserError('That file could not be read as a picture.', 415);
  img = img.resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true });
  // Keep transparency (logos) as PNG; everything else becomes a good-quality JPEG.
  const png = meta.format === 'png' && meta.hasAlpha;
  const out = png ? await img.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true })
                  : await img.jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  const ext = png ? 'png' : 'jpg';
  const path = `src/assets/${folder}/${slug(nameHint || file.name)}-${randomBytes(3).toString('hex')}.${ext}`;
  await q(`INSERT INTO uploads (path, mime, data, width, height, created_by) VALUES ($1, $2, $3, $4, $5, $6)`, [
    path, png ? 'image/png' : 'image/jpeg', out.data, out.info.width, out.info.height, who,
  ]);
  return { src: path.replace('src/assets/', ''), width: out.info.width, height: out.info.height };
}

export async function savePdf(file: File, nameHint: string, who: string) {
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new UserError('Please choose a PDF file.', 415);
  if (buf.length > MAX_PDF_BYTES) throw new UserError('That PDF is too large. Please use one under 4 MB (save it again with "Reduce file size").', 413);
  const path = `public/press/${slug(nameHint || file.name)}-${randomBytes(3).toString('hex')}.pdf`;
  await q(`INSERT INTO uploads (path, mime, data, created_by) VALUES ($1, 'application/pdf', $2, $3)`, [path, buf, who]);
  return { src: path.replace(/^public/, '') };
}

const cache = new Map<string, { mime: string; data: Buffer }>();

/** A file for the panel to show: an upload not yet published, or a file from the repository.
 *  `width` makes a small copy for lists. */
export async function readForPanel(path: string, width?: number): Promise<{ mime: string; data: Buffer } | null> {
  if (!/^(src\/assets|public)\/[\w./-]+$/.test(path) || path.includes('..')) return null;
  const key = `${path}@${width ?? ''}`;
  if (cache.has(key)) return cache.get(key)!;
  const up = await one<{ mime: string; data: Buffer }>('SELECT mime, data FROM uploads WHERE path = $1', [path]);
  let file: { mime: string; data: Buffer };
  if (up) file = { mime: up.mime, data: Buffer.from(up.data) };
  else {
    const data = await readFile(path);
    if (!data) return null;
    const ext = path.split('.').pop()!.toLowerCase();
    const mime = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', pdf: 'application/pdf', svg: 'image/svg+xml' }[ext] ?? 'application/octet-stream';
    file = { mime, data };
  }
  if (width && file.mime.startsWith('image/') && file.mime !== 'image/svg+xml') {
    file = { mime: 'image/jpeg', data: await sharp(file.data).rotate().resize({ width, withoutEnlargement: true }).jpeg({ quality: 75 }).toBuffer() };
  }
  if (cache.size > 300) cache.clear();
  if (!isLocal() || width) cache.set(key, file);
  return file;
}
