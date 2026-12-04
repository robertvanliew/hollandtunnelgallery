// Once a day (vercel.json "crons"), early morning Eastern time:
//  - rebuild the site, so exhibitions and events move from upcoming to current to past on their dates;
//  - back up the admin database;
//  - finish any newsletter send left half-way, and copy list changes to Resend;
//  - clean up: expired sign-in links and sessions, items deleted more than 30 days ago.
// Vercel calls it with "Authorization: Bearer $CRON_SECRET".
import type { APIRoute } from 'astro';
import { q } from '../../../admin/server/db';
import { env } from '../../../admin/server/env';
import { runBackup } from '../../../admin/server/backup';
import { advanceSend, settleScheduled } from '../../../admin/server/newsletters';
import { syncNow } from '../../../admin/server/resendSync';

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const secret = env('CRON_SECRET');
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Unauthorized', { status: 401 });
  const log: Record<string, string> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    try {
      const r = await fn();
      log[name] = typeof r === 'string' ? r : 'ok';
    } catch (e) {
      log[name] = `failed: ${(e as Error).message}`;
      console.error(`[cron] ${name}`, e);
    }
  };
  await step('rebuild', async () => {
    const hook = env('DEPLOY_HOOK_URL');
    if (!hook) return 'skipped (DEPLOY_HOOK_URL not set)';
    const r = await fetch(hook, { method: 'POST' });
    return r.ok ? 'started' : `failed (${r.status})`;
  });
  await step('backup', runBackup);
  await step('newsletters', async () => {
    await settleScheduled();
    const stuck = await q<{ id: number }>(`SELECT id FROM newsletters WHERE status = 'sending'`);
    for (const s of stuck) for (let i = 0; i < 10; i++) {
      const r = await advanceSend(s.id);
      if (r.status !== 'sending') break;
      await new Promise((res) => setTimeout(res, 3000));
    }
    return `${stuck.length} in progress`;
  });
  await step('mailing list -> Resend', async () => String(await syncNow(40_000)));
  await step('cleanup', async () => {
    await q(`DELETE FROM login_tokens WHERE expires_at < now() - interval '1 day'`);
    await q(`DELETE FROM sessions WHERE expires_at < now()`);
    await q(`DELETE FROM subscribers WHERE deleted_at < now() - interval '30 days'`);
    await q(`DELETE FROM inquiries WHERE deleted_at < now() - interval '30 days'`);
    await q(`DELETE FROM newsletters WHERE deleted_at < now() - interval '30 days'`);
    await q(`DELETE FROM inquiries WHERE spam AND created_at < now() - interval '90 days'`);
    await q(`DELETE FROM uploads WHERE published_at < now() - interval '7 days'`);
    await q(`DELETE FROM rate_limits WHERE at < now() - interval '1 day'`);
  });
  return new Response(JSON.stringify(log, null, 2), { headers: { 'Content-Type': 'application/json' } });
};
