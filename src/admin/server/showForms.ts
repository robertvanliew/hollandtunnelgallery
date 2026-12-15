// Exhibitions and events are the files in src/content/shows/<id>.json (see src/content.config.ts).
// The panel edits them through simpler forms; these adapters convert between the file and the form,
// keep every field the form doesn't show (video, links to profiles, etc.), and fill in the fields the
// site needs that can be worked out (dates as written, year, reception line with times).
import type { FieldSection, ImageValue } from '../../lib/fields';
import { timeRange } from '../../lib/hours';

export type ShowKind = 'exhibition' | 'event';
export type Raw = Record<string, any>;

export const isEventType = (type: string) => /^(Concert|Performance)/i.test(type ?? '');

const VENUE = 'Holland Tunnel Revisited, Newburgh';

export const EXHIBITION_FORM: FieldSection[] = [
  {
    title: 'The basics',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      { key: 'kind', label: 'Kind of show', type: 'text', help: 'Shown above the title, for example "Group exhibition" or "Solo exhibition · curated by Jane Doe".', placeholder: 'Exhibition' },
      { key: 'startDate', label: 'Opens', type: 'date', required: true },
      { key: 'endDate', label: 'Closes', type: 'date', help: 'Leave empty if the closing date is not decided yet.' },
      { key: 'dates', label: 'Dates as written on the website', type: 'text', help: 'Filled in for you from the dates above. Change it only if you want different wording.', placeholder: 'Oct 17 – Nov 22, 2026' },
      { key: 'reception', label: 'Opening reception', type: 'text', placeholder: 'Opening Friday, Oct 16, 5–8 pm, with live music' },
      { key: 'artists', label: 'Artists', type: 'strings', itemLabel: 'Artist name', help: 'Everyone in the show, one name per line. Drag to change the order.' },
      { key: 'venue', label: 'Where', type: 'text', placeholder: VENUE },
    ],
  },
  {
    title: 'Words',
    fields: [
      { key: 'description', label: 'Short description', type: 'textarea', help: 'Two or three sentences. Shown on the home page while the show is on, and in search results.' },
      { key: 'aboutTitle', label: 'Heading for the longer text', type: 'text', placeholder: 'About the show' },
      { key: 'about', label: 'About the show', type: 'textarea', help: 'The longer text on the show’s page. Leave an empty line between paragraphs.' },
      {
        key: 'statements', label: 'Artist statements', type: 'list', itemLabel: 'Statement', summary: 'by',
        fields: [
          { key: 'by', label: 'Artist', type: 'text', required: true },
          { key: 'title', label: 'Small line under the name (for example a country)', type: 'text' },
          { key: 'text', label: 'Statement', type: 'textarea', help: 'Leave an empty line between paragraphs.' },
        ],
      },
      {
        key: 'program', label: 'Program', type: 'list', itemLabel: 'Program item', summary: 'date',
        help: 'Openings, talks and concerts during the show.',
        fields: [
          { key: 'date', label: 'When', type: 'text', placeholder: 'Fri, Oct 16, 2026 · 5–8 pm' },
          { key: 'text', label: 'What', type: 'text' },
        ],
      },
    ],
  },
  {
    title: 'Pictures',
    fields: [
      { key: 'image', label: 'Main picture', type: 'image', captions: true, help: 'Shown at the top of the show’s page and on the home page.' },
      { key: 'gallery', label: 'More pictures', type: 'images', captions: true, help: 'Shown under "Photos & video". Drag to change the order.' },
      { key: 'artworks', label: 'These pictures are artworks: show them whole, never cropped', type: 'checkbox' },
    ],
  },
  {
    title: 'Press',
    fields: [
      { key: 'pressRelease', label: 'Press release (PDF)', type: 'pdf' },
      {
        key: 'press', label: 'Press coverage', type: 'list', itemLabel: 'Article', summary: 'title',
        fields: [
          { key: 'title', label: 'Headline', type: 'text', required: true },
          { key: 'outlet', label: 'Newspaper or website', type: 'text' },
          { key: 'url', label: 'Link', type: 'url' },
        ],
      },
    ],
  },
];

export const EVENT_FORM: FieldSection[] = [
  {
    title: 'The basics',
    fields: [
      { key: 'title', label: 'Title', type: 'text', required: true },
      {
        key: 'kind', label: 'Kind of event', type: 'select',
        options: [
          { value: 'Concert', label: 'Concert' },
          { value: 'Performance', label: 'Performance' },
        ],
      },
      { key: 'startDate', label: 'Date', type: 'date', required: true },
      { key: 'startTime', label: 'Starts', type: 'time' },
      { key: 'endTime', label: 'Ends', type: 'time' },
      { key: 'performers', label: 'Performers', type: 'strings', itemLabel: 'Performer', help: 'One name per line.' },
      { key: 'donation', label: 'Suggested donation', type: 'text', placeholder: '$10', help: 'Leave empty if it is free.' },
      { key: 'ticketUrl', label: 'Ticket or RSVP link (optional)', type: 'url' },
      { key: 'venue', label: 'Where', type: 'text', placeholder: VENUE },
    ],
  },
  {
    title: 'Words',
    fields: [
      { key: 'description', label: 'Description', type: 'textarea', help: 'What the evening is, who plays, and anything people should know.' },
    ],
  },
  {
    title: 'Pictures',
    fields: [
      { key: 'image', label: 'Picture', type: 'image' },
      { key: 'gallery', label: 'More pictures', type: 'images' },
    ],
  },
];

// ---- conversion -------------------------------------------------------------------------------------

const ASSET_PREFIX = '../../assets/';
const toSrc = (p?: string) => (p ? p.replace(ASSET_PREFIX, '') : '');
const toPath = (src: string) => (src.startsWith('/') ? src : ASSET_PREFIX + src);
const paras = (t: string) => t.split(/\n\s*\n/).map((s) => s.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
const clean = (s: unknown) => (typeof s === 'string' ? s.trim() : '');

/** "Oct 17 – Nov 22, 2026", "Nov 20, 2026", "Dec 30, 2026 – Jan 4, 2027". */
export function datesText(start: string, end?: string) {
  const d = (iso: string) => new Date(`${iso}T12:00:00`);
  const md = (iso: string) => d(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return start.slice(0, 4);
  if (!end || end === start) return `${md(start)}, ${start.slice(0, 4)}`;
  if (start.slice(0, 4) === end.slice(0, 4)) return `${md(start)} – ${md(end)}, ${end.slice(0, 4)}`;
  return `${md(start)}, ${start.slice(0, 4)} – ${md(end)}, ${end.slice(0, 4)}`;
}

/** "Friday, Nov 20, 4–7 pm" */
export function receptionText(date: string, startTime?: string, endTime?: string) {
  const day = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
  if (!startTime) return day;
  const span = endTime ? timeRange({ opens: startTime, closes: endTime }) : timeRange({ opens: startTime, closes: startTime }).replace(/^.*–/, '');
  return `${day}, ${span}`;
}

export function showToForm(raw: Raw, kind: ShowKind): Raw {
  const image: ImageValue | null = raw.image ? { src: toSrc(raw.image), alt: raw.imageAlt ?? '', ...(raw.imageCaption ? { caption: raw.imageCaption } : {}) } : null;
  const gallery: ImageValue[] = (raw.gallery ?? []).map((g: Raw) => ({ src: toSrc(g.image), alt: g.alt ?? '', ...(g.caption ? { caption: g.caption } : {}) }));
  const common = {
    title: raw.title ?? '',
    startDate: raw.startDate ?? '',
    venue: raw.venue ?? '',
    description: raw.description ?? '',
    image,
    gallery,
    artworks: !!raw.artworks,
  };
  if (kind === 'event')
    return {
      ...common,
      kind: /^Performance/i.test(raw.type ?? '') ? 'Performance' : 'Concert',
      startTime: raw.startTime ?? '',
      endTime: raw.endTime ?? '',
      performers: raw.performers ?? raw.artists ?? [],
      donation: raw.donation ?? '',
      ticketUrl: raw.ticketUrl ?? '',
    };
  return {
    ...common,
    kind: raw.type ?? 'Exhibition',
    endDate: raw.endDate ?? '',
    dates: raw.dates ?? '',
    reception: raw.reception ?? '',
    artists: raw.artists ?? [],
    aboutTitle: raw.aboutTitle ?? '',
    about: (raw.about ?? []).join('\n\n'),
    statements: (raw.statements ?? []).map((s: Raw) => ({ by: s.by ?? '', title: s.title ?? '', text: (s.paragraphs ?? []).join('\n\n') })),
    program: (raw.program ?? []).map((p: Raw) => ({ date: p.date ?? '', text: p.text ?? '' })),
    press: (raw.press ?? []).map((p: Raw) => ({ title: p.title ?? '', outlet: p.outlet ?? '', url: p.url ?? '' })),
    pressRelease: raw.pressRelease ?? null,
  };
}

/** Builds the file from the form, keeping every key the form doesn't cover. Empty optional fields are
 *  left out (the site hides missing fields). Key order follows the existing files. */
export function formToShow(form: Raw, kind: ShowKind, prev: Raw = {}): Raw {
  const out: Raw = { ...prev };
  const set = (k: string, v: unknown) => {
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
    if (empty) delete out[k];
    else out[k] = v;
  };
  const start = clean(form.startDate);
  out.title = clean(form.title);
  set('venue', clean(form.venue) || VENUE);
  out.startDate = start;
  out.year = Number(start.slice(0, 4)) || new Date().getFullYear();
  set('description', clean(form.description));
  const img = form.image as ImageValue | null;
  set('image', img?.src ? toPath(img.src) : '');
  set('imageAlt', img?.src ? clean(img.alt) : '');
  set('imageCaption', img?.src ? clean(img.caption) : '');
  set('artworks', form.artworks ? true : '');
  set('gallery', ((form.gallery ?? []) as ImageValue[]).filter((g) => g?.src).map((g) => ({ image: toPath(g.src), alt: clean(g.alt), ...(clean(g.caption) ? { caption: clean(g.caption) } : {}) })));

  if (kind === 'event') {
    const kindWord = form.kind === 'Performance' ? 'Performance' : 'Concert';
    // Older files say "Performance · poetry reading": keep that wording while the kind is unchanged.
    out.type = String(prev.type ?? '').startsWith(kindWord) ? prev.type : kindWord;
    // A few older events ran on two dates ("Mar 19 & Apr 2"): keep those while the date is unchanged.
    const sameDay = !!prev.startDate && start === prev.startDate;
    if (!sameDay) delete out.endDate;
    set('startTime', clean(form.startTime));
    set('endTime', clean(form.startTime) ? clean(form.endTime) : '');
    const performers = ((form.performers ?? []) as string[]).map(clean).filter(Boolean);
    // The form shows `artists` as performers when a file has none; don't copy them over unless edited.
    if (prev.performers === undefined && JSON.stringify(performers) === JSON.stringify(prev.artists ?? [])) delete out.performers;
    else set('performers', performers);
    set('donation', clean(form.donation));
    set('ticketUrl', clean(form.ticketUrl));
    out.dates = sameDay && prev.dates ? prev.dates : start ? datesText(start) : '';
    if (start && clean(form.startTime)) out.reception = receptionText(start, clean(form.startTime), clean(form.endTime));
    else if (start && !prev.reception) set('reception', '');
  } else {
    out.type = clean(form.kind) || 'Exhibition';
    const end = clean(form.endDate);
    set('endDate', end);
    // "Dates as written": refreshed from the dates unless the owner wrote her own wording.
    const auto = start ? datesText(start, end || undefined) : '';
    const typed = clean(form.dates);
    const prevAuto = prev.startDate ? datesText(prev.startDate, prev.endDate) : '';
    out.dates = !typed || typed === prevAuto ? auto : typed;
    set('reception', clean(form.reception));
    set('artists', ((form.artists ?? []) as string[]).map(clean).filter(Boolean));
    set('aboutTitle', clean(form.aboutTitle));
    set('about', paras(clean(form.about)));
    set(
      'statements',
      ((form.statements ?? []) as Raw[])
        .filter((s) => clean(s.by))
        .map((s) => {
          // The panel has no photo field for statements: keep a photo already in the file (matched by name).
          const old = ((prev.statements ?? []) as Raw[]).find((p) => p.by === clean(s.by));
          return {
            by: clean(s.by),
            ...(clean(s.title) ? { title: clean(s.title) } : {}),
            paragraphs: paras(clean(s.text)),
            ...(old?.photo ? { photo: old.photo, ...(old.photoAlt ? { photoAlt: old.photoAlt } : {}) } : {}),
          };
        }),
    );
    set('program', ((form.program ?? []) as Raw[]).filter((p) => clean(p.date) || clean(p.text)).map((p) => ({ date: clean(p.date), text: clean(p.text) })));
    set(
      'press',
      ((form.press ?? []) as Raw[]).filter((p) => clean(p.title)).map((p) => ({ title: clean(p.title), outlet: clean(p.outlet), url: clean(p.url) })),
    );
    set('pressRelease', form.pressRelease || '');
  }
  return order(out);
}

const KEY_ORDER = [
  'title', 'dates', 'year', 'venue', 'type', 'startDate', 'endDate', 'startTime', 'endTime', 'reception', 'description',
  'performers', 'donation', 'ticketUrl', 'image', 'imageAlt', 'imageCaption', 'artworks', 'gallery', 'video', 'artists', 'about', 'program', 'aboutTitle',
  'statements', 'press', 'pressRelease',
];
function order(o: Raw): Raw {
  const out: Raw = {};
  for (const k of KEY_ORDER) if (k in o) out[k] = o[k];
  for (const k of Object.keys(o)) if (!(k in out)) out[k] = o[k];
  return out;
}

/** Plain-language problems that block publishing. */
export function validateShow(raw: Raw, kind: ShowKind): string[] {
  const p: string[] = [];
  if (!raw.title) p.push('Add a title.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.startDate ?? '')) p.push(kind === 'event' ? 'Choose the date.' : 'Choose the opening date.');
  if (raw.endDate && raw.endDate < raw.startDate) p.push('The closing date is before the opening date.');
  if (raw.image && !raw.imageAlt) p.push('Describe the main picture (the "Describe this picture" box).');
  (raw.gallery ?? []).forEach((g: Raw, i: number) => { if (!g.alt) p.push(`Describe picture ${i + 1} under "More pictures".`); });
  (raw.press ?? []).forEach((a: Raw) => { if (!/^https?:\/\//.test(a.url ?? '')) p.push(`Add the link (starting with https://) for the article "${a.title}".`); });
  if (raw.endTime && raw.startTime && raw.endTime <= raw.startTime) p.push('The end time is before the start time.');
  return p;
}

/** Upcoming, current or past, from the dates (the site moves shows the same way, every night). */
export function showStatus(raw: Raw, today: string): 'upcoming' | 'current' | 'past' {
  const start = raw.startDate ?? '';
  const end = raw.endDate && raw.endDate.length === 10 ? raw.endDate : start;
  if (start > today) return 'upcoming';
  if (end >= today) return 'current';
  return 'past';
}

/** A file name (= web address) from a title and year: "spring-salon-2027". */
export function slugFor(title: string, year: string | number) {
  const base = title
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    .split('-').slice(0, 6).join('-') || 'untitled';
  return `${base}-${year}`;
}
