// "After Dia": the Dia Beacon + Newburgh day-trip planner (src/pages/dia-beacon-day-trip.astro).
// Builds a timed plan for one date and one way of travelling. Used twice with the same code: at build
// time (the plan search engines and AI assistants read) and in the browser (when a visitor picks a day).
//
// Facts about other places were checked on their own sites on CHECKED. Hours change with the seasons:
// re-check Dia, the shuttle and the galleries a few times a year and update CHECKED when you do.
// Train times are never written here; the plan links to the MTA's own planner instead.
import { DAYS, timeRange, type Hours } from './hours';

export const CHECKED = '2026-12-16';
export const CHECKED_TEXT = 'December 16, 2026';

export type Travel = 'train' | 'car';
export interface ShowOn { title: string; url: string }
export interface Step { time: string; title: string; body: string; kind?: 'dia' | 'htg' | 'move' | 'walk' | 'note'; href?: string; order?: number }
export interface Plan { headline: string; summary: string; steps: Step[]; warn?: string }

export const LINKS = {
  dia: 'https://www.diaart.org/visit/visit-our-locations-sites/dia-beacon-beacon-united-states',
  diaTickets: 'https://diaart.org/visit/tickets',
  trainTime: 'https://www.mta.info/schedules',
  shuttle: 'https://www.mta.info/article/changes-newburgh-beacon-connecting-service-january-2026',
  annStreet: 'https://www.annstreetgallery.org',
  bankArt: 'https://www.bankartgallery.com',
  washington: 'https://parks.ny.gov/visit/historic-sites/washingtons-headquarters-state-historic-site',
  stormKing: 'https://stormking.org/visit/',
};

/** Dia Beacon (diaart.org): Friday–Monday, 10 am–4 pm, last admission 3:30; closed Christmas Eve,
 *  Christmas Day, New Year's Day and Thanksgiving (a Thursday, already closed). */
const DIA_DAYS = new Set([5, 6, 0, 1]); // JS getDay(): Fri, Sat, Sun, Mon
const DIA_CLOSED = (iso: string) => /-(12-24|12-25|01-01)$/.test(iso);
/** Other Newburgh galleries, per each gallery's site (see /art-in-newburgh). */
const ANN_STREET: Record<number, string> = { 6: '1–5 pm', 0: '1–5 pm' };
const BANK_ART: Record<number, string> = { 5: '5–9 pm', 6: '1–6 pm', 0: 'noon–5 pm' };
/** The Bridge Shuttle rides free through the end of 2026 (NYS DOT / MTA). */
const SHUTTLE_FREE_UNTIL = '2026-12-31';
const STORM_KING_REOPENS = '2027-03-31';

/** '13:00' -> '1 pm'. */
const clock12 = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
};
const day = (iso: string) => new Date(`${iso}T12:00:00`).getDay();
export const dayName = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long' });
export const dateLabel = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
export const chipLabel = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return { wd: d.toLocaleDateString('en-US', { weekday: 'short' }), md: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) };
};

export const diaOpen = (iso: string) => DIA_DAYS.has(day(iso)) && !DIA_CLOSED(iso);

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const a = (href: string, text: string) => `<a href="${href}"${href.startsWith('http') ? ' rel="noopener"' : ''}>${text}</a>`;

export interface Gallery { name: string; street: string; hours: Hours; email: string; mapsUrl: string }

/** The day's plan. `show` is the exhibition on view that day at Holland Tunnel, if any. */
export function buildPlan(iso: string, travel: Travel, g: Gallery, show: ShowOn | null): Plan {
  const wd = day(iso);
  const span = g.hours.days[DAYS[(wd + 6) % 7]] ?? null;
  const dia = diaOpen(iso);
  const steps: Step[] = [];
  const shuttle = `the ${a(LINKS.shuttle, 'Newburgh–Beacon Bridge Shuttle')} bus (its local route stops in downtown Newburgh${iso <= SHUTTLE_FREE_UNTIL ? '; free through 2026' : ''})`;

  if (!dia && !span) {
    return {
      headline: `${dayName(iso)} doesn’t work for this trip`,
      summary: `Dia Beacon is open Friday to Monday and ${esc(g.name)} on ${DAYS.filter((d) => g.hours.days[d]).map((d) => d[0].toUpperCase() + d.slice(1)).join(' and ')}. Pick a Saturday or Sunday to see both.`,
      steps: [],
      warn: DIA_CLOSED(iso) ? 'Dia Beacon is closed on Christmas Eve, Christmas Day and New Year’s Day.' : undefined,
    };
  }

  if (travel === 'train') {
    steps.push({
      time: dia ? '9:15 am' : '11:30 am', kind: 'move', title: 'Train to Beacon',
      body: `Metro-North’s Hudson Line from Grand Central; the fastest trains take about 75 minutes. ${a(LINKS.trainTime, 'Find a train on the MTA site')}${dia ? ' that reaches Beacon around 10:30.' : '.'}`,
    });
  }
  if (dia) {
    steps.push({
      time: '10:30 am', kind: 'dia', title: 'Dia Beacon', href: LINKS.dia,
      body: `${travel === 'train' ? 'A short walk from the station. ' : 'On-site parking is limited; on busy weekends there is more at the train station. '}Open 10 am–4 pm (last entry 3:30). Booking ahead is suggested: ${a(LINKS.diaTickets, 'tickets on diaart.org')}. Free for Beacon and Newburgh residents. The café is open until 3:45 if you want lunch first.`,
    });
  }

  const cross = travel === 'train'
    ? `A taxi or rideshare over the Newburgh–Beacon Bridge takes about 15 minutes. Or take ${shuttle}; check its timetable first.`
    : 'Drive over the Newburgh–Beacon Bridge (I-84), about 15 minutes.';
  // When the gallery is closed (Friday, Monday) Dia gets the whole day and Newburgh is the late afternoon.
  const late = dia && !span;
  if (dia) steps.push({ time: late ? '3:45 pm' : '1:00 pm', kind: 'move', title: 'Cross the river to Newburgh', body: cross });

  if (span) {
    const what = show
      ? `On view: ${a(show.url, esc(show.title))}.`
      : `Between exhibitions that day; ${a('/exhibitions', 'see what’s on')}.`;
    steps.push({
      time: dia ? '1:30 pm' : clock12(span.opens),
      kind: 'htg', title: esc(g.name), href: '/',
      body: `${esc(g.street)}, in the Historic District. Open ${timeRange(span)}, free, no ticket needed. ${what} The 1860 warehouse also holds a baby grand and a garden.`,
    });
  } else {
    steps.push({
      time: '4:15 pm', kind: 'note', title: `${esc(g.name)} is closed on ${dayName(iso)}s`,
      body: `It’s open ${DAYS.filter((d) => g.hours.days[d]).map((d) => d[0].toUpperCase() + d.slice(1) + 's').join(' and ')}${g.hours.byAppointment ? `, and by appointment: ${a(`mailto:${g.email}?subject=${encodeURIComponent(`Visit on ${dateLabel(iso)}`)}`, 'write to ask')}` : ''}.`,
    });
  }

  const walk: string[] = [];
  if (ANN_STREET[wd]) walk.push(`${a(LINKS.annStreet, 'Ann Street Gallery')}, 104 Ann Street (${ANN_STREET[wd]})`);
  if (BANK_ART[wd]) walk.push(`${a(LINKS.bankArt, 'Bank Art Gallery')}, 94 Broadway (${BANK_ART[wd]})`);
  if (walk.length)
    steps.push({
      time: wd === 5 ? '5:00 pm' : '2:30 pm', order: wd === 5 ? 2 : 0, kind: 'walk', title: wd === 5 ? 'Friday night on Broadway' : 'Two more galleries, a few blocks away',
      body: `${walk.join(', and ')}. Hours from each gallery’s own site; check before you go.`,
    });
  steps.push({
    time: late ? '4:30 pm' : '3:45 pm', order: 1, kind: 'walk', title: 'Washington’s Headquarters',
    body: `${a(LINKS.washington, 'The Hasbrouck House')}, 84 Liberty Street, where Washington kept his headquarters at the end of the Revolutionary War, with a view across the Hudson. Check seasonal hours.`,
  });
  steps.push({
    time: wd === 5 ? '7:00 pm' : late ? '5:30 pm' : '5:00 pm', order: 3, kind: 'move', title: travel === 'train' ? 'Back to Beacon for the train' : 'Home',
    body: travel === 'train'
      ? `Taxi or shuttle back over the bridge. ${a(LINKS.trainTime, 'Check return trains')} before you leave the gallery.`
      : iso >= STORM_KING_REOPENS
        ? `Another time: ${a(LINKS.stormKing, 'Storm King Art Center')} is 15 minutes south of Newburgh.`
        : `Come back in spring: ${a(LINKS.stormKing, 'Storm King Art Center')}, 15 minutes south, reopens March 31, 2027.`,
  });

  const both = dia && span;
  return {
    headline: both ? `${dateLabel(iso)}: Dia in the morning, Newburgh in the afternoon` : dia ? `${dateLabel(iso)}: Dia, then Newburgh` : `${dateLabel(iso)}: Newburgh (Dia is closed)`,
    summary: both
      ? `Both are open. ${show ? `At Holland Tunnel: ${esc(show.title)}.` : ''}`
      : dia
        ? `Dia is open; ${esc(g.name)} isn’t, but you can ask for an appointment.`
        : `Dia Beacon is closed on ${dayName(iso)}s${DIA_CLOSED(iso) ? ' and holidays' : ''}, so this is a Newburgh afternoon.`,
    // Friday's evening gallery hours come after Washington's Headquarters.
    steps: [...steps.filter((s) => s.order === undefined), ...steps.filter((s) => s.order !== undefined).sort((x, y) => x.order! - y.order!)],
    warn: DIA_CLOSED(iso) ? 'Dia Beacon is closed on Christmas Eve, Christmas Day and New Year’s Day.' : undefined,
  };
}

/** The plan as HTML (an ordered timeline), the same at build time and in the browser. */
export function planHtml(p: Plan) {
  const head = `<h3 class="tp-head">${p.headline}</h3><p class="tp-sum">${p.summary}</p>${p.warn ? `<p class="tp-warn">${p.warn}</p>` : ''}`;
  if (!p.steps.length) return head;
  return `${head}<ol class="tp-steps">${p.steps
    .map((s) => `<li class="tp-step tp-${s.kind ?? 'walk'}"><span class="tp-time">${s.time}</span><div class="tp-body"><h4>${s.href ? a(s.href, s.title) : s.title}</h4><p>${s.body}</p></div></li>`)
    .join('')}</ol>`;
}
