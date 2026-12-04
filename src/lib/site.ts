// Gallery info (name, contact, address, hours, social links) lives in src/data/gallery.json, edited in
// the admin panel. Everything below is derived from it, so one change there reaches every page.
import galleryData from '../data/gallery.json';
import { DAYS, hasOpenDays, hoursText, openingHoursSpecification, timeRange, type Day, type Hours } from './hours';

export const SITE_URL = 'https://www.hollandtunnelgallery.com';

/** One switch for the private demo: false = noindex everywhere + robots.txt disallow. */
export const PUBLIC_SITE = import.meta.env.PUBLIC_SITE === 'true';

export interface GalleryInfo {
  name: string;
  email: string;
  phone: string;
  address: { street: string; city: string; region: string; postalCode: string; country: string };
  /** "Historic District, between Broadway and First Street". The part before the first comma is the short form. */
  area: string;
  hours: Hours;
  admission: string;
  social: { label: string; url: string; handle?: string }[];
  /** Lines separated by "\n". */
  footerNote: string;
}

export const GALLERY_INFO = galleryData as GalleryInfo;
export const HOURS: Hours = GALLERY_INFO.hours;
export const SOCIAL = GALLERY_INFO.social;

export const EMAIL = GALLERY_INFO.email;

/** Gallery phone. PHONE_TEL is for tel: links and structured data ("+1-347-743-4755"). */
export const PHONE = GALLERY_INFO.phone;
export const PHONE_TEL = (() => {
  const d = PHONE.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `+1-${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `+${d}`;
})();

/** Date the artist research was last reviewed (shown in each profile's "Sources & verification" box). */
export const LAST_REVIEWED = '2026-09-27';

const A = GALLERY_INFO.address;
export const ADDRESS = {
  '@type': 'PostalAddress',
  streetAddress: A.street,
  addressLocality: A.city,
  addressRegion: A.region,
  postalCode: A.postalCode,
  addressCountry: A.country,
} as const;

/** "Newburgh, NY" */
export const CITY_REGION = `${A.city}, ${A.region}`;
/** "Newburgh, NY 12550" */
export const CITY_LINE = `${CITY_REGION} ${A.postalCode}`;
/** "46 Chambers Street, Newburgh, NY 12550" */
export const ADDRESS_LINE = `${A.street}, ${CITY_LINE}`;
/** "Historic District" (the area text up to its first comma). */
export const AREA_SHORT = GALLERY_INFO.area.split(',')[0].trim();
/** Social profile URLs, for structured data sameAs. */
export const SOCIAL_URLS = SOCIAL.map((s) => s.url);
/** Admission in running text: "free". */
export const ADMISSION_LOWER = GALLERY_INFO.admission.charAt(0).toLowerCase() + GALLERY_INFO.admission.slice(1);

/** "Open Saturday & Sunday, 1–5 pm"; "Open by appointment" when there are no regular days. */
export function openLine(h: Hours = HOURS) {
  if (hasOpenDays(h)) return `Open ${hoursText(h)}`;
  return h.byAppointment ? 'Open by appointment' : 'Closed';
}

/** "Saturday and Sunday 1–5 pm", for running text without "from … to". Empty with no regular days. */
export function hoursPlain(h: Hours = HOURS) {
  return openingHoursSpecification(h)
    .map((g) => {
      const days = g.dayOfWeek;
      const idx = days.map((d) => DAYS.indexOf(d.toLowerCase() as Day));
      const run = days.length >= 3 && idx.every((x, i) => i === 0 || x === idx[i - 1] + 1);
      const list = run
        ? `${days[0]}–${days[days.length - 1]}`
        : days.length === 1
          ? days[0]
          : `${days.slice(0, -1).join(', ')} and ${days[days.length - 1]}`;
      return `${list} ${timeRange(g)}`;
    })
    .join(', and ');
}

/** ", and by appointment" when the gallery also opens by appointment, else "". */
export const AND_BY_APPOINTMENT = HOURS.byAppointment ? ', and by appointment' : '';

export const GALLERY = {
  '@type': 'ArtGallery',
  '@id': `${SITE_URL}/#gallery`,
  name: GALLERY_INFO.name,
  url: `${SITE_URL}/`,
  address: ADDRESS,
} as const;

export const NAV = [
  { href: '/exhibitions', label: 'Exhibitions', key: 'exhibitions' },
  { href: '/events', label: 'Events', key: 'events' },
  { href: '/artists', label: 'Artists', key: 'artists' },
  { href: '/rent', label: 'Rent', key: 'rent' },
  { href: '/schools', label: 'Schools', key: 'schools' },
  { href: '/shop', label: 'Shop', key: 'shop' },
  { href: '/about', label: 'About', key: 'about' },
] as const;
// "Visit" is drawn by the header as a separate button; Cinema Club lives in the home page program.
