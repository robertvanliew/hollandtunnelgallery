// Image rights, the way Google Images and Wikipedia-style pages read them. Every published photo says, in its
// ImageObject structured data and in the photo viewer, who made it, who holds the rights, and where the terms
// are (/image-use). With `license` + `acquireLicensePage` + a credit, Google Images can show the photo's
// credit and its "Licensable" details. Artworks stay © their artists: nothing here gives anyone permission;
// the terms page says how to ask.
import { SITE_URL } from './site';

export const LICENSE_URL = `${SITE_URL}/image-use`;
export const ACQUIRE_URL = `${SITE_URL}/image-use#ask`;
const GALLERY = 'Holland Tunnel Gallery';

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export interface PersonRef { name: string; url?: string }
const person = (p: PersonRef) => ({ '@type': 'Person', name: p.name, ...(p.url ? { url: p.url } : {}) });

/**
 * One photo as an ImageObject. `artist`: the photo shows an artwork by this person (creator, © notice).
 * `about`: the people the photo shows (portraits, concerts).
 */
export function imageObject(o: {
  src: string;
  name?: string;
  caption: string;
  description?: string;
  artist?: PersonRef;
  about?: PersonRef[];
  partOf?: string;
}) {
  return {
    '@type': 'ImageObject',
    contentUrl: new URL(o.src, SITE_URL).href,
    ...(o.name ? { name: o.name } : {}),
    caption: o.caption,
    ...(o.description ? { description: o.description } : {}),
    ...(o.artist
      ? { creator: person(o.artist), creditText: o.artist.name, copyrightNotice: `© ${o.artist.name}. All rights reserved.` }
      : { creditText: GALLERY }),
    ...(o.about?.length ? { about: o.about.length === 1 ? person(o.about[0]) : o.about.map(person) } : {}),
    license: LICENSE_URL,
    acquireLicensePage: ACQUIRE_URL,
    ...(o.partOf ? { isPartOf: { '@id': o.partOf } } : {}),
  };
}

/** The viewer's rights line (HTML): "© Artist. All rights reserved. · Image use" for artworks, a credit for
 *  everything else, always with the link to the terms. */
export function rightsLine(artist?: string) {
  const link = `<a href="/image-use">Image use</a>`;
  return `<span class="lb-rights">${artist ? `© ${esc(artist)}. All rights reserved.` : `Photo: ${GALLERY}`} · ${link}</span>`;
}
