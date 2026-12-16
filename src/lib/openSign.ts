// The live Open sign: what the status bar (every page) and Plan your visit say about being open right now.
// Paulien flips it from the admin panel's Home screen ("We're open now" / "Closed today" / "Regular hours");
// with no flip, the regular hours decide. Shared by the server (api/open, the admin) and the browser.
import { DAYS, clock, type Hours } from './hours';

export type SignState = 'open' | 'closed';
/** Stored in the settings table under "open_sign". `until` is epoch ms; the sign switches itself off then. */
export interface Sign {
  state: SignState;
  until: number;
  at: number;
  by?: string;
}

const TZ = 'America/New_York';

/** Newburgh's clock: weekday key, YYYY-MM-DD, and minutes since midnight. */
export function nyNow(now = new Date()) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return {
    day: p.weekday.toLowerCase() as (typeof DAYS)[number],
    date: `${p.year}-${p.month}-${p.day}`,
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

const mins = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Today's regular opening span, or null. */
export const spanToday = (h: Hours, now = new Date()) => h.days[nyNow(now).day] ?? null;

/** True when the regular hours say the gallery is open at this moment. */
export function openBySchedule(h: Hours, now = new Date()) {
  const s = spanToday(h, now);
  if (!s) return false;
  const m = nyNow(now).minutes;
  return m >= mins(s.opens) && m < mins(s.closes);
}

/** When a flip made now should switch itself off: "open" lasts to today's closing time (or 3 hours outside
 *  regular hours), "closed" to midnight. */
export function untilFor(state: SignState, h: Hours, now = new Date()) {
  const { minutes } = nyNow(now);
  const minuteStart = now.getTime() - (now.getTime() % 60_000);
  const at = (m: number) => minuteStart + (m - minutes) * 60_000;
  if (state === 'closed') return at(24 * 60);
  const s = spanToday(h, now);
  // Outside regular hours: three hours, ending on the next half hour ("until 3 pm", not "until 2:49 pm").
  return s && minutes < mins(s.closes) ? at(mins(s.closes)) : at(Math.ceil((minutes + 180) / 30) * 30);
}

/** A stored sign that has not run out yet. */
export const activeSign = (s: Sign | null | undefined, now = Date.now()): Sign | null => (s && s.until > now ? s : null);

/** "5 pm", "5:30 pm". */
export const clockAt = (ms: number) =>
  new Date(ms).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s?([AP])M/, (_, x) => ` ${x.toLowerCase()}m`);

/** When the gallery next opens by its regular hours: "today at 1 pm", "tomorrow at 1 pm", "Saturday at 1 pm".
 *  Null when it has no regular open days (by appointment only). */
export function nextOpening(h: Hours, now = new Date()) {
  const { day, minutes } = nyNow(now);
  const today = DAYS.indexOf(day);
  for (let i = 0; i <= 7; i++) { // through the same weekday next week
    const d = DAYS[(today + i) % 7];
    const s = h.days[d];
    if (!s || (i === 0 && minutes >= mins(s.opens))) continue;
    const name = i === 0 ? 'today' : i === 1 ? 'tomorrow' : d[0].toUpperCase() + d.slice(1);
    return `${name} at ${clock(s.opens, true)}`;
  }
  return null;
}

/** The words the website shows, or null to keep the regular-hours line. With no flip from the admin, the
 *  regular hours run it on their own: "Open now until 5 pm" while open, "Closed now · Opens Saturday at 1 pm"
 *  the rest of the week. */
export function signLine(sign: Sign | null, h: Hours, now = new Date()): { text: string; live: boolean } | null {
  if (sign?.state === 'open') return { text: `Open now until ${clockAt(sign.until)}. Come on in`, live: true };
  if (sign?.state === 'closed') return { text: 'Closed today', live: false };
  if (openBySchedule(h, now)) return { text: `Open now until ${clockAt(untilFor('open', h, now))}`, live: true };
  const next = nextOpening(h, now);
  return next ? { text: `Closed now · Opens ${next}`, live: false } : null;
}
