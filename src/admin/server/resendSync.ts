// Keeps Resend's contact list in step with the panel's mailing list, so newsletters can go out as
// Resend Broadcasts (free for up to 1,000 contacts, no limit on emails; see TECHNICAL_HANDOFF.md).
//
// The database is the list of record. Before each send, and once a day:
//  1. reconcile: anyone who unsubscribed through a newsletter link (Resend-hosted) is marked
//     unsubscribed here too, in case a webhook was missed;
//  2. push: one CSV import to Resend with every address whose state changed (new subscribers as
//     subscribed; unsubscribed, bounced or deleted ones as unsubscribed, so they are never emailed).
import { getSetting, one, q, setSetting } from './db';
import { env } from './env';
import { resend } from './mail';

export const markDirty = () => setSetting('resend_dirty', true);

/** The Resend segment holding the whole list. RESEND_SEGMENT_ID (the site's signup form uses it too),
 *  else one created on first use. */
export async function allSegment(): Promise<string | null> {
  const fromEnv = env('RESEND_SEGMENT_ID');
  if (fromEnv) return fromEnv;
  const saved = await getSetting<string | null>('resend_segment_all', null);
  if (saved) return saved;
  const r = resend();
  if (!r) return null;
  const { data, error } = await r.segments.create({ name: 'Holland Tunnel newsletter (everyone)' });
  if (error || !data) throw new Error(`Could not create the Resend segment: ${error?.message}`);
  await setSetting('resend_segment_all', data.id);
  return data.id;
}

/** Brings website signups that reached Resend but not the list into the list (for example people who
 *  signed up before the database was connected, or while it was briefly unreachable). Only addresses
 *  the list has never held, and that are not on the do-not-email list, are added: someone deleted or
 *  unsubscribed in the panel is never brought back. Reads every contact, not one segment, because early
 *  signups were saved with no segment. */
export async function pullSignups() {
  const r = resend();
  if (!r) return 0;
  const found: { email: string; first_name: string; last_name: string; created_at: string }[] = [];
  let after: string | undefined;
  for (let page = 0; page < 200; page++) {
    const { data, error } = await r.contacts.list({ limit: 100, ...(after ? { after } : {}) } as any);
    if (error || !data) break;
    for (const c of data.data)
      if (!c.unsubscribed) found.push({ email: c.email.trim().toLowerCase(), first_name: c.first_name ?? '', last_name: c.last_name ?? '', created_at: c.created_at });
    if (!data.has_more || !data.data.length) break;
    after = data.data[data.data.length - 1].id;
  }
  await setSetting('resend_pull_at', new Date().toISOString());
  if (!found.length) return 0;
  const added = await q(
    `INSERT INTO subscribers (email, first_name, last_name, source, created_at, resend_state)
     SELECT f.email, f.first_name, f.last_name, 'Website signup', COALESCE(f.created_at::timestamptz, now()), 'subscribed'
     FROM jsonb_to_recordset($1::jsonb) AS f(email text, first_name text, last_name text, created_at text)
     WHERE NOT EXISTS (SELECT 1 FROM suppression s WHERE s.email = f.email)
     ON CONFLICT (email) DO NOTHING RETURNING email`,
    [JSON.stringify(found)],
  );
  return added.length;
}

/** pullSignups, at most every few minutes (the Mailing list page calls this as it opens). */
export async function pullSignupsIfStale(minutes = 5) {
  const last = await getSetting<string | null>('resend_pull_at', null);
  if (last && Date.now() - Date.parse(last) < minutes * 60_000) return 0;
  return pullSignups();
}

/** Pulls unsubscribes made in Resend back into the list. */
export async function reconcile() {
  const r = resend();
  if (!r) return 0;
  await pullSignups().catch((e) => console.error('[resend] signups not pulled', e));
  const segmentId = await allSegment();
  let after: string | undefined;
  const unsub: string[] = [];
  for (let page = 0; page < 200; page++) {
    const { data, error } = await r.contacts.list({ limit: 100, ...(segmentId ? { segmentId } : {}), ...(after ? { after } : {}) } as any);
    if (error || !data) break;
    for (const c of data.data) if (c.unsubscribed) unsub.push(c.email.toLowerCase());
    if (!data.has_more || !data.data.length) break;
    after = data.data[data.data.length - 1].id;
  }
  if (!unsub.length) return 0;
  const changed = await q(
    `UPDATE subscribers SET status = 'unsubscribed', resend_state = 'unsubscribed', updated_at = now()
     WHERE email = ANY($1::text[]) AND status = 'subscribed' RETURNING email`,
    [unsub],
  );
  await q(
    `INSERT INTO suppression (email, reason) SELECT unnest($1::text[]), 'Unsubscribed (newsletter link)' ON CONFLICT (email) DO NOTHING`,
    [changed.map((c) => c.email)],
  );
  await q(`UPDATE subscribers SET resend_state = 'unsubscribed' WHERE email = ANY($1::text[])`, [unsub]);
  return changed.length;
}

interface SyncJob {
  importId: string;
  states: Record<string, 'subscribed' | 'unsubscribed'>;
  startedAt: string;
}

/** Starts pushing changes to Resend. Returns 'done' when nothing needs sending, or the job. */
export async function startPush(): Promise<'done' | 'unavailable' | SyncJob> {
  const r = resend();
  if (!r) return 'unavailable';
  const running = await getSetting<SyncJob | null>('resend_sync', null);
  if (running && Date.now() - Date.parse(running.startedAt) < 15 * 60_000) return running;
  const rows = await q<{ email: string; first_name: string; last_name: string; resend_state: string | null; target: 'subscribed' | 'unsubscribed' }>(
    `SELECT email, first_name, last_name, resend_state,
       CASE WHEN deleted_at IS NULL AND status = 'subscribed' AND NOT EXISTS (SELECT 1 FROM suppression x WHERE x.email = s.email)
            THEN 'subscribed' ELSE 'unsubscribed' END AS target
     FROM subscribers s`,
  );
  const push = rows.filter((x) => {
    if (x.target === 'subscribed') return x.resend_state !== 'subscribed';
    return x.resend_state === 'subscribed'; // only tell Resend about unsubscribes for addresses it has
  });
  if (!push.length) {
    await setSetting('resend_dirty', false);
    return 'done';
  }
  const segmentId = await allSegment();
  const esc = (s: string) => (/[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const csv = ['email,first_name,last_name,unsubscribed', ...push.map((x) => [x.email, x.first_name, x.last_name, x.target === 'subscribed' ? 'false' : 'true'].map(esc).join(','))].join('\n');
  const { data, error } = await r.contacts.imports.create({
    file: new Blob([csv], { type: 'text/csv' }),
    columnMap: { email: 'email', firstName: 'first_name', lastName: 'last_name', unsubscribed: 'unsubscribed' },
    onConflict: 'upsert',
    ...(segmentId ? { segments: [{ id: segmentId }] } : {}),
  });
  if (error || !data) throw new Error(`Resend import failed: ${error?.message}`);
  const job: SyncJob = { importId: data.id, states: Object.fromEntries(push.map((x) => [x.email, x.target])), startedAt: new Date().toISOString() };
  await setSetting('resend_sync', job);
  return job;
}

/** Checks a running push. 'done' once Resend has finished importing. */
export async function checkPush(): Promise<'done' | 'running' | { failed: string }> {
  const r = resend();
  const job = await getSetting<SyncJob | null>('resend_sync', null);
  if (!r || !job) return 'done';
  const { data, error } = await r.contacts.imports.get(job.importId);
  if (error || !data) return { failed: error?.message ?? 'unknown error' };
  if (data.status === 'failed') {
    await setSetting('resend_sync', null);
    return { failed: 'Resend could not import the list.' };
  }
  if (data.status !== 'completed') return 'running';
  const subs = Object.entries(job.states).filter(([, s]) => s === 'subscribed').map(([e]) => e);
  const unsubs = Object.entries(job.states).filter(([, s]) => s === 'unsubscribed').map(([e]) => e);
  if (subs.length) await q(`UPDATE subscribers SET resend_state = 'subscribed' WHERE email = ANY($1::text[])`, [subs]);
  if (unsubs.length) await q(`UPDATE subscribers SET resend_state = 'unsubscribed' WHERE email = ANY($1::text[])`, [unsubs]);
  await setSetting('resend_sync', null);
  await setSetting('resend_dirty', false);
  return 'done';
}

/** Full sync, waiting (up to `maxMs`) for Resend. Used by the daily job. */
export async function syncNow(maxMs = 50_000) {
  await reconcile();
  const start = await startPush();
  if (start === 'done' || start === 'unavailable') return start;
  const until = Date.now() + maxMs;
  while (Date.now() < until) {
    await new Promise((res) => setTimeout(res, 3000));
    const s = await checkPush();
    if (s !== 'running') return s;
  }
  return 'running';
}

/** For a newsletter to some groups: a temporary Resend segment holding just those people.
 *  Free plans allow 3 segments, so earlier temporary segments are removed first. */
export async function createSendSegment(newsletterId: number, emails: string[]) {
  const r = resend();
  if (!r) throw new Error('Email is not configured.');
  const stale = await q<{ id: number; segment_id: string }>(
    `SELECT id, segment_id FROM newsletters WHERE segment_id IS NOT NULL AND id <> $1 AND status IN ('sent','failed','draft')`,
    [newsletterId],
  );
  for (const s of stale) {
    await r.segments.remove(s.segment_id).catch(() => null);
    await q('UPDATE newsletters SET segment_id = NULL WHERE id = $1', [s.id]);
  }
  const { data, error } = await r.segments.create({ name: `Newsletter ${newsletterId} recipients` });
  if (error || !data) throw new Error(`Could not create a Resend segment: ${error?.message}. On the free plan, at most 3 segments can exist; remove unused ones in Resend.`);
  const csv = ['email', ...emails].join('\n');
  const imp = await r.contacts.imports.create({
    file: new Blob([csv], { type: 'text/csv' }),
    columnMap: { email: 'email' },
    onConflict: 'skip',
    segments: [{ id: data.id }],
  });
  if (imp.error || !imp.data) throw new Error(`Resend import failed: ${imp.error?.message}`);
  return { segmentId: data.id, importId: imp.data.id };
}

export async function importStatus(importId: string): Promise<'completed' | 'running' | 'failed'> {
  const r = resend();
  if (!r) return 'failed';
  const { data } = await r.contacts.imports.get(importId);
  if (!data) return 'failed';
  return data.status === 'completed' ? 'completed' : data.status === 'failed' ? 'failed' : 'running';
}

/** Tells Resend never to email this address again (bounces, complaints). */
export async function unsubscribeInResend(email: string) {
  const r = resend();
  if (!r) return;
  await r.contacts.update({ email, unsubscribed: true } as any).catch(() => null);
  await q(`UPDATE subscribers SET resend_state = 'unsubscribed' WHERE email = $1 AND resend_state IS NOT NULL`, [email]);
}

export const isDirty = () => getSetting<boolean>('resend_dirty', false);
export const lastSyncInfo = () => one<{ value: unknown }>(`SELECT value FROM settings WHERE key = 'resend_sync'`);
