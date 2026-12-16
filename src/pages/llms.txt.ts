import type { APIRoute } from 'astro';
import { SITE_URL, EMAIL, PHONE, ADDRESS, ADDRESS_LINE, GALLERY_INFO, HOURS, SOCIAL, ADMISSION_LOWER } from '../lib/site';
import { hasOpenDays, hoursText } from '../lib/hours';

// Gallery facts (address, hours, admission, social links) come from src/data/gallery.json.
const STATES: Record<string, string> = { NY: 'New York' };
import { onView, longDate } from '../lib/onview';
import { loadArchive } from '../lib/people';

// /llms.txt: a plain-language map of the site for AI assistants (ChatGPT, Claude, Perplexity, Copilot).
// Google says it ignores this file; other assistants may read it. Built from the same data as the pages,
// so "on view now" is always current after each (daily) build. Facts only, nothing promotional.
export const GET: APIRoute = async () => {
  const ov = await onView();
  const a = await loadArchive();
  const shows = [...a.shows.values()].filter((s) => !s.isMusic).length;
  const now =
    ov?.status === 'current'
      ? `On view now: ${ov.show.title}${ov.closes ? `, through ${longDate(ov.closes)}` : ''} (${SITE_URL}${ov.show.url}).`
      : ov?.status === 'upcoming'
        ? `Next exhibition: ${ov.show.title}, opening ${longDate(ov.show.startDate)} (${SITE_URL}${ov.show.url}).`
        : 'The next exhibition will be announced soon.';

  const g = GALLERY_INFO;
  const region = STATES[ADDRESS.addressRegion] ?? ADDRESS.addressRegion;
  const hours = hasOpenDays(HOURS)
    ? `Open ${hoursText(HOURS).replace(/ & /g, ' and ')}${HOURS.byAppointment ? ', and by appointment' : ''}.`
    : HOURS.byAppointment ? 'Open by appointment.' : '';
  const body = `# ${g.name}

> ${g.name} is a contemporary art gallery, music room and film club at ${ADDRESS.streetAddress}, ${ADDRESS.addressLocality}, ${region} ${ADDRESS.postalCode}, in the Hudson Valley. It was founded in 1997 by Dutch artist Paulien Lethen in a garden shed in Williamsburg, Brooklyn, which The New York Times called a front-runner for the tiniest gallery in the metropolitan area. It has been in an 1860 warehouse in Newburgh's Historic District since 2018.

## Visit
- ${hours} Admission is ${ADMISSION_LOWER}.
- Address: ${ADDRESS_LINE} (${g.area.includes(',') ? g.area.slice(g.area.indexOf(',') + 1).trim() : g.area}).
- ${now}
- Contact: ${EMAIL} · ${PHONE}

## Main pages
- [Home](${SITE_URL}/): what's on, opening hours, map and directions
- [Exhibitions](${SITE_URL}/exhibitions): current, upcoming and past shows (${shows} on record, 2017 to today)
- [Events](${SITE_URL}/events): concerts, performances, poetry and Cinema Club film nights
- [Artists](${SITE_URL}/artists): profiles of artists and musicians who have shown or played at Holland Tunnel
- [Rent the studio](${SITE_URL}/rent): a 900 sq ft second-floor art studio at ${ADDRESS.streetAddress}, by the hour or by the month
- [School visits](${SITE_URL}/schools): field trips and lesson plans for middle and high schools in the Hudson Valley
- [Shop](${SITE_URL}/shop): the Holland Tunnel Gallery book, an artist cookbook and a tote bag
- [About](${SITE_URL}/about): history from the 1997 Williamsburg garden shed to Paros, Greece and Newburgh
- [Art in Newburgh](${SITE_URL}/art-in-newburgh): visitor guide to galleries, Newburgh Open Studios and nearby art and history
- [Dia Beacon day trip planner](${SITE_URL}/dia-beacon-day-trip): a timed plan for any day: Dia Beacon in the morning, then across the Hudson to Newburgh's free galleries, by train from NYC or by car
- [Stairmasters](${SITE_URL}/stairmasters): the staircase gallery in Williamsburg (Framed, Delft Blues)

## Key facts
- Founder, director and curator: Paulien Lethen, Dutch artist, born in Utrecht, the Netherlands.
- Locations: Williamsburg, Brooklyn (1997–2019); Parikia, Paros, Greece (since 2000, summers); Newburgh, NY (since 2018).
- The New York Times (Roberta Smith, 1998): "One of the quirkiest spaces in Williamsburg … a front-runner for first place as the tiniest gallery in the metropolitan area."
- Wikipedia: https://en.wikipedia.org/wiki/Holland_Tunnel_Gallery
${SOCIAL.map((s) => `- ${s.label}: ${s.url}`).join('\n')}
`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
