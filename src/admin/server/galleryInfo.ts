// Gallery details for emails, from the site's own data (src/data/gallery.json via src/lib/site.ts),
// so the address in newsletters and replies changes when it changes on the website.
import { ADDRESS } from '../../lib/site';

export const ADDRESS_LINE = () => `${ADDRESS.streetAddress}, ${ADDRESS.addressLocality}, ${ADDRESS.addressRegion} ${ADDRESS.postalCode}`;
