// The live Open sign, for the website's status bar. Public and cheap: the CDN keeps each answer for
// 20 seconds, so a flip in the admin panel shows on the site within about half a minute.
import type { APIRoute } from 'astro';
import { getSetting } from '../../admin/server/db';
import { activeSign, type Sign } from '../../lib/openSign';

export const prerender = false;

export const GET: APIRoute = async () => {
  let sign: Sign | null = null;
  try {
    sign = activeSign(await getSetting<Sign | null>('open_sign', null));
  } catch {
    // No database (local preview without one): the regular hours decide.
  }
  return new Response(JSON.stringify(sign ? { state: sign.state, until: sign.until } : {}), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=0, must-revalidate',
      'CDN-Cache-Control': 'public, s-maxage=20, stale-while-revalidate=40',
    },
  });
};
