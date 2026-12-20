// "Who's in this photo": the photo viewer's side panel (src/components/Lightbox.astro), built at build time.
// Every enlargeable photo gets a panel:
//   - the people it names (full name, or a surname such as "Duo Laroo/Byrd"), each previewed and linked to
//     their profile, or to their statement on the show page while they have no profile;
//   - otherwise the show or event it belongs to, with the people in it (a group shot, a room view).
// Pages render the cards as <template>s with <PhotoPanels>; photo links name theirs with data-person
// (space-separated keys) and fall back to the page's data-lb-context template.
import { getImage } from 'astro:assets';
import { htgYears, lifeYears, rolesLine, truncate, type Archive, type Person, type Show } from './people';

export interface Card { key: string; name: string; href: string; cta: string; thumb?: string; meta: string; bio: string; seen?: string;
  /** Their whole statement for this show, read beside the photo in place of the short bio. */
  statement?: string[] }
export interface Context {
  key: string;
  kicker: string;
  title: string;
  meta: string;
  text: string;
  people: { name: string; href?: string; thumb?: string; meta: string }[];
  href: string;
  cta: string;
}

/** Only a person's own picture: a show's photo beside their name would credit them with someone else's work. */
const thumbOf = async (src?: ImageMetadata | null) =>
  src ? (await getImage({ src, width: 192, height: 192, fit: 'cover', format: 'webp' })).src : undefined;

export const slugify = (t: string) =>
  t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const stId = (by: string) => `st-${slugify(by)}`;

/** A person's card: their picture, roles, a short bio and a link to their profile. */
export async function profileCard(p: Person, a: Archive): Promise<Card> {
  const yrs = htgYears(p, a);
  return {
    key: p.slug, name: p.name, href: p.url!, cta: 'View profile',
    thumb: await thumbOf(p.image),
    meta: [rolesLine(p), lifeYears(p)].filter(Boolean).join(' · '),
    bio: truncate(p.bio_short, 240),
    seen: yrs.length ? `At Holland Tunnel ${yrs.length > 3 ? `${yrs[0]}–${yrs[yrs.length - 1]}, ${p.showIds.length} shows` : yrs.join(', ')}` : undefined,
  };
}

const surname = (name: string) => name.trim().split(/\s+/).pop()!;
const escRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The panel data for one show. `onShowPage`: statement links stay on the page (#st-…); elsewhere they
 * point at the show page.
 */
export async function showPanel(s: Show, a: Archive, onShowPage = true) {
  const people = (a.showPeople.get(s.id) ?? []).map((slug) => a.bySlug.get(slug)!).filter(Boolean);
  const published = people.filter((p) => p.published);
  const cards = new Map<string, Card>(); // by display name
  for (const p of published) {
    const st = s.statements?.find((x) => x.by === p.name || a.findByName(x.by)?.slug === p.slug);
    cards.set(p.name, { ...(await profileCard(p, a)), statement: st?.paragraphs });
  }
  for (const st of s.statements ?? []) {
    const p = a.findByName(st.by);
    if (cards.has(st.by) || (p && cards.has(p.name))) continue;
    cards.set(st.by, {
      key: stId(st.by), name: st.by, href: `${onShowPage ? '' : s.url}#${stId(st.by)}`, cta: onShowPage ? 'See it on this page' : 'See the show',
      thumb: await thumbOf(st.photo),
      meta: `${s.isMusic ? 'In' : 'Exhibiting in'} ${s.title}, ${s.year}`,
      bio: truncate(st.paragraphs.join(' '), 240),
      statement: st.paragraphs,
    });
  }
  // Anyone else with a profile can be named in a caption too (a musician photographed during a show).
  const everyone = [...a.bySlug.values()].filter((p) => p.published);
  // A surname is only trusted when no one else on the site (profile or not) or in this show shares it.
  const surnameCount = new Map<string, number>();
  const allNames = new Set([...[...a.bySlug.values()].map((p) => p.name), ...cards.keys(), ...(s.artists ?? []), ...(s.performers ?? [])]);
  for (const n of allNames) surnameCount.set(surname(n), (surnameCount.get(surname(n)) ?? 0) + 1);
  const used = new Set<Card>();

  /** The people a photo names, in the order they are named (at most four). Full names first; a surname
   *  alone counts when it is a whole, capitalised word and no one else on the site shares it. */
  async function find(...texts: (string | undefined)[]) {
    for (const t of texts) {
      if (!t) continue;
      const hits: { at: number; card: Card }[] = [];
      const add = async (name: string, at: number, make: () => Promise<Card>) => {
        if (hits.some((h) => h.card.name === name)) return;
        // Never inside a name already found ("Slick" in "Marisa Slick").
        if (hits.some((h) => at >= h.at && at < h.at + h.card.name.length)) return;
        let c = cards.get(name);
        if (!c) { c = await make(); cards.set(name, c); }
        hits.push({ at, card: c });
      };
      for (const c of [...cards.values()]) { const i = t.indexOf(c.name); if (i >= 0) await add(c.name, i, async () => c); }
      for (const p of everyone) {
        const i = t.indexOf(p.name);
        if (i >= 0) await add(p.name, i, () => profileCard(p, a));
      }
      for (const p of everyone) {
        if (t.includes(p.name)) continue;
        const sn = surname(p.name);
        if (sn.length < 4 || surnameCount.get(sn) !== 1 || sn === p.name) continue;
        const m = new RegExp(`(^|[^\\p{L}])${escRe(sn)}(?![\\p{L}])`, 'u').exec(t);
        if (m) await add(p.name, m.index + m[1].length, () => profileCard(p, a));
      }
      if (hits.length) {
        const found = hits.sort((x, y) => x.at - y.at).slice(0, 4).map((h) => h.card);
        found.forEach((c) => used.add(c));
        return found;
      }
    }
    return [];
  }
  const keys = (cs: Card[]) => (cs.length ? cs.map((c) => c.key).join(' ') : undefined);

  // The fallback: the show itself and who is in it.
  const listed = await Promise.all(published.slice(0, 6).map(async (p) => ({
    name: p.name, href: p.url ?? undefined, thumb: await thumbOf(p.image), meta: rolesLine(p),
  })));
  const others = [...(s.artists ?? []), ...(s.performers ?? [])]
    .filter((n) => !published.some((p) => p.name === n || a.findByName(n)?.slug === p.slug))
    .slice(0, Math.max(0, 6 - listed.length))
    .map((name) => ({ name, href: cards.get(name)?.href, thumb: cards.get(name)?.thumb, meta: s.isMusic ? 'Musician' : 'Artist' }));
  const context: Context = {
    key: `show-${s.id}`,
    kicker: s.isMusic ? 'At this event' : 'In this show',
    title: s.title,
    meta: [s.isMusic ? (s.reception ?? s.dates) : s.dates, 'Holland Tunnel Gallery'].join(' · '),
    text: truncate(s.description ?? s.about?.[0] ?? '', 200),
    people: [...listed, ...others],
    href: onShowPage ? '#sp-h' : s.url,
    cta: onShowPage ? (s.isMusic ? 'Everyone who played' : 'Everyone in this show') : s.isMusic ? 'See the event' : 'See the show',
  };
  return { cards, find, keys, context, used: () => [...used] };
}
