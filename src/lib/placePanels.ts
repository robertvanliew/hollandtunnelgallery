// The photo viewer's side panel for photos of a place rather than of a show or a person: the gallery,
// the studio for rent, Holland Tunnel Paros. Each says what the place is and links to the next step
// (plan a visit, check availability). Render with <PhotoPanels context={...} />; photos name one with
// data-context (ViewerImage's `context`). Facts only from src/data (gallery.json, rentals.json, about.json).
import type { Context } from './photoPanel';
import { ADDRESS, CITY_REGION, GALLERY_INFO, hoursPlain, HOURS, AND_BY_APPOINTMENT } from './site';
import { hasOpenDays } from './hours';

const open = hasOpenDays(HOURS) ? `Open ${hoursPlain(HOURS)}${AND_BY_APPOINTMENT}.` : HOURS.byAppointment ? 'Open by appointment.' : '';

/** The gallery in Newburgh: address, hours, admission, and a link to plan a visit. */
export const galleryPanel = (href = '/#visit'): Context => ({
  key: 'gallery', kicker: 'Visit', title: GALLERY_INFO.name,
  meta: `${ADDRESS.streetAddress} · ${CITY_REGION}`,
  text: [open, GALLERY_INFO.admission === 'Free' ? 'Admission is free.' : `Admission: ${GALLERY_INFO.admission}.`].filter(Boolean).join(' '),
  people: [], href, cta: 'Plan your visit',
});

/** The second-floor studio for rent (same words as the Rent page). */
export const studioPanel = (href = '/rent#inquire'): Context => ({
  key: 'studio', kicker: 'This space', title: 'The studio for rent',
  meta: `900 sq ft · 2nd floor · ${ADDRESS.streetAddress}`,
  text: 'A second-floor studio in an 1860 warehouse in Newburgh: wide wooden floors, tall ceilings, large windows and a sliding barn door. By the hour or by the month.',
  people: [], href, cta: 'Check availability',
});

/** Holland Tunnel Paros, the summer house on the island (from the About page). */
export const parosPanel = (): Context => ({
  key: 'paros', kicker: 'Parikia, Paros, Greece · since July 2000', title: 'Holland Tunnel Paros',
  meta: 'An 18th-century Cycladic merchant’s house',
  text: 'Every summer Paulien Lethen and Heleen Schuttevaêr open the house for exhibitions, concerts, poetry readings, artist talks and drawing classes.',
  people: [], href: '/exhibitions/paros-remembered-2025', cta: 'See Paros Remembered (2025)',
});
