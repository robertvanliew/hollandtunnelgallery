// 1200×630 link-preview card for each exhibition and event, generated at build time.
import type { APIRoute } from 'astro';
import { loadArchive } from '../../../lib/people';
import { showOgCard } from '../../../lib/shareCards';

export async function getStaticPaths() {
  const a = await loadArchive();
  return [...a.shows.keys()].map((id) => ({ params: { id } }));
}

export const GET: APIRoute = async ({ params }) => {
  const a = await loadArchive();
  return new Response(new Uint8Array(await showOgCard(a.shows.get(params.id!)!)), { headers: { 'Content-Type': 'image/jpeg' } });
};
