// Opening hours: stored once (src/data/gallery.json, edited in the admin panel as a 7-day table) and
// written out everywhere they appear: the status bar, footer, Visit section, FAQs, meta descriptions
// and the ArtGallery structured data. Change the hours in one place and every sentence follows.

export const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
export type Day = (typeof DAYS)[number];

/** "13:00" style, 24-hour. */
export interface OpenSpan {
  opens: string;
  closes: string;
}

export interface Hours {
  /** null (or missing) = closed that day. */
  days: Partial<Record<Day, OpenSpan | null>>;
  /** Also open by appointment. */
  byAppointment: boolean;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const SHORT: Record<Day, string> = {
  monday: 'Mon', tuesday: 'Tue', wednesday: 'Wed', thursday: 'Thu', friday: 'Fri', saturday: 'Sat', sunday: 'Sun',
};

const parse = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return { h: h || 0, m: m || 0 };
};
export const clock = (t: string, withMeridiem: boolean) => {
  const { h, m } = parse(t);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const mer = h < 12 || h === 24 ? 'am' : 'pm';
  if (h === 12 && m === 0) return 'noon';
  return `${h12}${m ? `:${String(m).padStart(2, '0')}` : ''}${withMeridiem ? ` ${mer}` : ''}`;
};
const meridiem = (t: string) => (parse(t).h < 12 ? 'am' : 'pm');

/** "1–5 pm", "11 am–5 pm", "1:30–5 pm", "noon–5 pm". */
export function timeRange(s: OpenSpan, dash = '–') {
  const same = meridiem(s.opens) === meridiem(s.closes) && clock(s.opens, false) !== 'noon';
  const from = clock(s.opens, !same);
  return `${from}${dash}${clock(s.closes, true)}`;
}

/** Days grouped by identical hours, in week order. */
function groups(h: Hours) {
  const out: { days: Day[]; span: OpenSpan }[] = [];
  for (const d of DAYS) {
    const s = h.days[d];
    if (!s) continue;
    const g = out.find((x) => x.span.opens === s.opens && x.span.closes === s.closes);
    if (g) g.days.push(d);
    else out.push({ days: [d], span: s });
  }
  return out;
}

const consecutive = (days: Day[]) => days.every((d, i) => i === 0 || DAYS.indexOf(d) === DAYS.indexOf(days[i - 1]) + 1);

/** "Saturday & Sunday", "Thursday–Sunday", "Friday, Saturday & Sunday" (non-consecutive). */
function dayList(days: Day[], names: (d: Day) => string, and: string) {
  if (days.length >= 3 && consecutive(days)) return `${names(days[0])}–${names(days[days.length - 1])}`;
  if (days.length === 1) return names(days[0]);
  return `${days.slice(0, -1).map(names).join(', ')} ${and} ${names(days[days.length - 1])}`;
}

/** True when the gallery has regular opening days. */
export const hasOpenDays = (h: Hours) => groups(h).length > 0;

/** "Saturday & Sunday, 1–5 pm" (several groups joined with "; "). Empty when there are no open days. */
export function hoursText(h: Hours) {
  return groups(h)
    .map((g) => `${dayList(g.days, cap, '&')}, ${timeRange(g.span)}`)
    .join('; ');
}

/** "Sat & Sun 1–5 pm", for tight spaces such as meta descriptions. */
export function hoursShort(h: Hours) {
  return groups(h)
    .map((g) => `${dayList(g.days, (d) => SHORT[d], '&')} ${timeRange(g.span)}`)
    .join('; ');
}

/** "Saturday and Sunday from 1 to 5 pm", for full sentences. */
export function hoursSentence(h: Hours) {
  return groups(h)
    .map((g) => {
      const { opens, closes } = g.span;
      const same = meridiem(opens) === meridiem(closes) && clock(opens, false) !== 'noon';
      return `${dayList(g.days, cap, 'and')} from ${clock(opens, !same)} to ${clock(closes, true)}`;
    })
    .join(', and ');
}

/** "Saturday & Sunday, 1–5 pm, and by appointment"; "By appointment" when there are no open days. */
export function hoursWithAppointment(h: Hours) {
  const t = hoursText(h);
  if (!t) return h.byAppointment ? 'By appointment' : 'Closed';
  return h.byAppointment ? `${t}, and by appointment` : t;
}

/** schema.org OpeningHoursSpecification entries. */
export function openingHoursSpecification(h: Hours) {
  return groups(h).map((g) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: g.days.map(cap),
    opens: g.span.opens,
    closes: g.span.closes,
  }));
}

/** Opening span on a given YYYY-MM-DD date, or null if closed that day. */
export function spanOn(h: Hours, iso: string): OpenSpan | null {
  const d = new Date(`${iso}T12:00:00`).getDay(); // 0 = Sunday
  return h.days[DAYS[(d + 6) % 7]] ?? null;
}
