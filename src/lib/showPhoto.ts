// A show's card that opens in the photo viewer (Lightbox.astro): the photo large, with the show, its artists
// and a link to its page beside it. The card's own link still goes to the show page (data-full names the
// photo), so search engines, "open in new tab" and visitors without JavaScript all reach the show.
import { getImage } from 'astro:assets';
import type { Archive, Show } from './people';
import { showPanel, type Context } from './photoPanel';
import { captionHtml } from './caption';
import { rightsLine } from './imageRights';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const plain = (t: string) => t.replace(/\*/g, '');

/** Attributes for the card's <a>, and the side panel to render with <PhotoPanels cards={[]} context>. */
export async function showPhoto(s: Show, a: Archive) {
  const image = (s.image ?? s.cardImage)!;
  const alt = (s.image ? s.imageAlt : s.cardImageAlt) ?? s.title;
  const caption = (s.image && s.imageCaption) || alt;
  const full = await getImage({ src: image, width: Math.min(image.width, 1200), format: 'webp' }); // 1200 at most, to protect the artists
  const thumb = await getImage({ src: image, width: 192, height: 192, fit: 'cover', format: 'webp' });
  // A picture that opens with the name of someone in the show is their work: credit them.
  const by = caption.split(',')[0].trim();
  const inShow = (s.artists ?? []).includes(by) || (a.showPeople.get(s.id) ?? []).some((slug) => a.bySlug.get(slug)?.name === by);
  const photos = (s.image ? 1 : 0) + (s.gallery?.length ?? 0);
  const context: Context = {
    ...(await showPanel(s, a, false)).context,
    key: `card-${s.id}`,
    ...(photos > 1 ? { cta: `See all ${photos} photos` } : {}),
  };
  return {
    image,
    alt,
    context,
    attrs: {
      href: s.url,
      'data-lb': '',
      'data-full': full.src,
      'data-thumb': thumb.src,
      'data-w': image.width,
      'data-h': image.height,
      'data-alt': plain(caption),
      'data-cap': captionHtml(caption) + (plain(caption) !== alt ? `<span class="lb-desc">${esc(alt)}</span>` : '') +
        rightsLine(inShow ? by : s.artworks ? 'the artist' : undefined),
      'data-context': context.key,
      'aria-haspopup': 'dialog' as const,
    },
  };
}
