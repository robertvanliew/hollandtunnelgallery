import { ADDRESS, GALLERY, GALLERY_INFO, HOURS, LAST_REVIEWED, SITE_URL } from './site';
import { spanOn } from './hours';
import { linkItems, type Archive, type Person, type Show } from './people';
import { filmEmbed } from './film';

const abs = (path: string) => new URL(path, SITE_URL).href;

/** A YYYY-MM-DD date as a full ISO 8601 datetime at noon in New York (Google's ProfilePage and
 *  VideoObject dates must include a time and time zone, or Search Console flags "invalid datetime"). */
export function nyDateTime(date: string) {
  const noonUtc = new Date(`${date}T16:00:00Z`);
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })
    .formatToParts(noonUtc).find((x) => x.type === 'timeZoneName')!.value; // e.g. "GMT-4"
  const h = Number(tz.replace('GMT', '')) || 0;
  return `${date}T12:00:00${h < 0 ? '-' : '+'}${String(Math.abs(h)).padStart(2, '0')}:00`;
}

/** A YYYY-MM-DD date at a local New York hour (0–23, may be fractional), with the right UTC offset. */
function nyAt(date: string, hour: number) {
  const [h, m] = [Math.floor(hour), Math.round((hour % 1) * 60)];
  const off = nyDateTime(date).slice(-6); // "-05:00" or "-04:00" for that day
  return `${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00${off}`;
}

/** Start and end as full datetimes. Concerts and one-day events use the hours in their listing
 *  ("4–7 pm", "3 pm"); otherwise the gallery's opening hours on those days (src/data/gallery.json), or
 *  1–5 pm when the gallery is closed that day. Validators flag date-only events. */
function eventTimes(s: Show): [string, string] {
  const end = s.endDate ?? s.startDate;
  const full = /^\d{4}-\d{2}-\d{2}$/;
  if (!full.test(s.startDate) || !full.test(end)) return [s.startDate, end]; // year-only dates stay as they are
  // Events edited in the admin panel carry exact 24-hour times ("16:00").
  if (s.startTime && end === s.startDate) {
    const t = (v: string) => { const [h, mm] = v.split(':').map(Number); return h + (mm || 0) / 60; };
    const from = t(s.startTime);
    const to = s.endTime ? t(s.endTime) : from + 2;
    return [nyAt(s.startDate, from), nyAt(s.startDate, to > from ? to : from + 2)];
  }
  const m = (s.reception ?? '').match(/(\d{1,2})(?::(\d{2}))?\s*(?:–|-|to)?\s*(?:(\d{1,2})(?::(\d{2}))?)?\s*(am|pm)/i);
  const pm = (h: number) => (m?.[5]?.toLowerCase() === 'pm' && h < 12 ? h + 12 : h);
  if (m && end === s.startDate) {
    const from = pm(Number(m[1])) + Number(m[2] ?? 0) / 60;
    const to = m[3] ? pm(Number(m[3])) + Number(m[4] ?? 0) / 60 : from + 2;
    return [nyAt(s.startDate, from), nyAt(s.startDate, to > from ? to : from + 2)];
  }
  const hour = (t: string | undefined, fallback: number) => {
    if (!t) return fallback;
    const [h, m] = t.split(':').map(Number);
    return Number.isFinite(h) ? h + (m || 0) / 60 : fallback;
  };
  return [nyAt(s.startDate, hour(spanOn(HOURS, s.startDate)?.opens, 13)), nyAt(end, hour(spanOn(HOURS, end)?.closes, 17))];
}

const LOCATION = { '@type': 'ArtGallery', name: GALLERY_INFO.name, address: ADDRESS } as const;
const ORGANIZER = { '@type': 'ArtGallery', name: GALLERY_INFO.name, url: `${SITE_URL}/` } as const;

/** Event photo when a page doesn't pass the show's own image: the gallery interior. */
const FALLBACK_EVENT_IMAGE = '/img/gallery-installation-view-1.webp';

/** A show as ExhibitionEvent, or MusicEvent for concerts and performances.
 *  Google's Event rich results recommend endDate, image and offers on every event (Search Console flags
 *  them as missing otherwise), so all three are always present: one-day events end the day they start,
 *  and entry is free (concerts ask only a suggested donation at the door). */
export function eventNode(s: Show, opts: { image?: string; performers?: Person[] } = {}) {
  const [startDate, endDate] = eventTimes(s);
  const node: Record<string, unknown> = {
    '@type': s.isMusic ? 'MusicEvent' : 'ExhibitionEvent',
    '@id': `${abs(s.url)}#event`,
    name: s.title,
    url: abs(s.url),
    description: s.description ?? `${s.type} at Holland Tunnel Gallery (${s.venue}), ${s.dates}.`,
    startDate,
    endDate,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: LOCATION,
    organizer: ORGANIZER,
    image: [abs(opts.image ?? FALLBACK_EVENT_IMAGE)],
    isAccessibleForFree: true,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
      url: s.ticketUrl ?? abs(s.url),
      validFrom: /^\d{4}-\d{2}-\d{2}$/.test(s.startDate) ? nyAt(s.startDate, 0) : s.startDate,
    },
  };
  // Performers: linked profiles first, then everyone else the show names (Google recommends a performer
  // on every event; for exhibitions these are the exhibiting artists). Never guessed: only listed names.
  const linked = (opts.performers ?? []).map((p) => ({
    '@type': 'Person',
    name: p.name,
    ...(p.url ? { url: abs(p.url), '@id': `${abs(p.url)}#person` } : {}),
  }));
  const named = [...(s.artists ?? []), ...(s.performers ?? [])]
    .filter((n) => !linked.some((p) => p.name === n))
    .map((name) => ({ '@type': 'Person', name }));
  if (linked.length || named.length) node.performer = [...linked, ...named];
  return node;
}

export function profileGraph(p: Person, a: Archive, imageUrl?: string, filmThumb?: string) {
  const url = abs(p.url!);
  const personId = `${url}#person`;
  const sameAs = linkItems(p).map((l) => l.url).filter((u) => u.startsWith('http'));
  const events = p.showIds.map((id) => a.shows.get(id)!);
  const music = events.filter((s) => s.isMusic).map((s) => eventNode(s, { performers: [p] }));
  const exhibitions = events.filter((s) => !s.isMusic).map((s) => eventNode(s, { performers: [p] }));
  const person: Record<string, unknown> = {
    '@type': 'Person',
    '@id': personId,
    name: p.name,
    url,
    description: p.bio_short,
    jobTitle: p.roles.slice(0, 3).join(', ') || undefined,
    alternateName: p.also_known_as.length ? p.also_known_as : undefined,
    birthDate: p.born || undefined,
    deathDate: p.died || undefined,
    alumniOf: p.education.filter((e) => e.school).map((e) => ({ '@type': 'EducationalOrganization', name: e.school })),
    image: imageUrl ? abs(imageUrl) : undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    performerIn: music.length ? music : undefined,
    subjectOf: exhibitions.length ? exhibitions : undefined,
  };
  for (const k of Object.keys(person)) {
    const v = person[k];
    if (v === undefined || (Array.isArray(v) && v.length === 0)) delete person[k];
  }
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'ProfilePage',
        '@id': url,
        url,
        name: `${p.name} · Holland Tunnel Gallery`,
        dateModified: nyDateTime(LAST_REVIEWED),
        mainEntity: { '@id': personId },
        isPartOf: { '@type': 'WebSite', name: 'Holland Tunnel Gallery', url: `${SITE_URL}/` },
      },
      person,
      ...(p.video && filmThumb
        ? [{
            '@type': 'VideoObject',
            '@id': `${url}#film`,
            name: p.video.title,
            description: p.video.description || `A short film about ${p.name}, made for Holland Tunnel Gallery.`,
            thumbnailUrl: [abs(filmThumb)],
            uploadDate: nyDateTime(p.video.uploadDate),
            ...(p.video.duration ? { duration: p.video.duration } : {}),
            ...(filmEmbed(p.video.url) ? { embedUrl: filmEmbed(p.video.url)!.src.split('?')[0] } : { contentUrl: abs(p.video.url) }),
            about: { '@id': personId },
            publisher: { '@type': 'ArtGallery', name: 'Holland Tunnel Gallery', url: `${SITE_URL}/` },
          }]
        : []),
      breadcrumbs([
        ['Home', '/'],
        ['Artists & Musicians', '/artists'],
        [p.name, p.url!],
      ]),
    ],
  };
}

export function breadcrumbs(items: [string, string][]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(path) })),
  };
}

export function directoryGraph(published: Person[]) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': abs('/artists'),
        url: abs('/artists'),
        name: 'Artists & Musicians · Holland Tunnel Gallery',
        description:
          'Profiles of the artists and musicians who have shown and performed at Holland Tunnel Gallery since 1997.',
        about: {
          ...GALLERY,
          foundingDate: '1997',
          founder: { '@type': 'Person', name: 'Paulien Lethen', url: abs('/artists/paulien-lethen') },
        },
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: published.length,
          itemListElement: published.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(p.url!), name: p.name })),
        },
      },
      breadcrumbs([
        ['Home', '/'],
        ['Artists & Musicians', '/artists'],
      ]),
    ],
  };
}
