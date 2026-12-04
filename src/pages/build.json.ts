// Which commit this deployment was built from. The admin panel checks it after Publish to tell the
// owner when her change is live.
import type { APIRoute } from 'astro';

export const prerender = true;

export const GET: APIRoute = () =>
  new Response(
    JSON.stringify({ commit: process.env.VERCEL_GIT_COMMIT_SHA ?? 'local', built: new Date().toISOString() }),
    { headers: { 'Content-Type': 'application/json' } },
  );
