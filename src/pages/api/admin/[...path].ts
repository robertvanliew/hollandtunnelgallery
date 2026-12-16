// The admin panel's API. Every request is checked here: signed in (except the two login steps),
// role (Owner-only routes), and, for anything that changes data, a custom header that other websites
// cannot send (CSRF protection) plus a matching Origin.
import type { APIContext, APIRoute } from 'astro';
import { EDITABLE } from '../../../data/editable';
import {
  inviteUser, listUsers, rateLimited, passwordLogin, redeemLink, removeUser, requestLink, setSessionCookie, signOut, userFromCookie, type User,
} from '../../../admin/server/auth';
import { audit, getSetting, q, setSetting } from '../../../admin/server/db';
import {
  createItem, deployStatus, discardDraft, draftCount, getItem, listItems, listVersions, markDeleted, preview, publish,
  rename, restoreVersion, saveDraft, syncLive, undeleteNew, UserError, type Kind,
} from '../../../admin/server/content';
import { readForPanel, saveImage, savePdf } from '../../../admin/server/files';
import * as subs from '../../../admin/server/subscribers';
import * as nl from '../../../admin/server/newsletters';
import * as inq from '../../../admin/server/inquiries';
import { checkPush, isDirty, pullSignupsIfStale, startPush, reconcile } from '../../../admin/server/resendSync';
import { runBackup } from '../../../admin/server/backup';
import { resend } from '../../../admin/server/mail';
import { env } from '../../../admin/server/env';
import { isLocal, repoName } from '../../../admin/server/repo';
import { showToForm } from '../../../admin/server/showForms';
import { activeSign, clockAt, signLine, untilFor, type Sign } from '../../../lib/openSign';
import { HOURS, openLine } from '../../../lib/site';

export const prerender = false;

type Ctx = APIContext & { user: User; body: any; parts: string[]; url: URL };
type Handler = (c: Ctx) => Promise<unknown>;
interface Route { method: string; pattern: RegExp; handler: Handler; owner?: boolean; public?: boolean }

const routes: Route[] = [];
const on = (method: string, path: string, handler: Handler, opts: { owner?: boolean; public?: boolean } = {}) =>
  routes.push({ method, pattern: new RegExp(`^${path.replace(/:\w+/g, '([^/]+)')}$`), handler, ...opts });

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const download = (body: string | Buffer, name: string, type = 'text/csv; charset=utf-8') =>
  new Response(body as BodyInit, { headers: { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } });
const int = (v: unknown) => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new UserError('Bad request.');
  return n;
};
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

// ---- login --------------------------------------------------------------------------------------------

on('POST', 'login', async ({ body, request, clientAddress, url }) => {
  const email = String(body?.email ?? '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) throw new UserError('Please type your email address.');
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || clientAddress || 'unknown';
  const r = await requestLink(email, ip, url.origin);
  if (r === 'limited') throw new UserError('Too many tries. Please wait 15 minutes and try again.', 429);
  return { ok: true };
}, { public: true });

on('POST', 'login/verify', async ({ body, request, cookies, url }) => {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (await rateLimited(`verify-ip:${ip}`, 30, 15)) throw new UserError('Too many tries. Please wait 15 minutes.', 429);
  const r = await redeemLink(String(body?.token ?? ''), request.headers.get('user-agent') ?? '');
  if (!r) throw new UserError('This sign-in link has expired or was already used. Ask for a new one.', 401);
  setSessionCookie(cookies, r.sid, url.protocol === 'https:');
  return { ok: true };
}, { public: true });

on('POST', 'login/password', async ({ body, request, cookies, url, clientAddress }) => {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || clientAddress || 'unknown';
  const r = await passwordLogin(String(body?.email ?? ''), String(body?.password ?? ''), ip, request.headers.get('user-agent') ?? '');
  if (r === 'limited') throw new UserError('Too many tries. Please wait 15 minutes and try again.', 429);
  if (!r) throw new UserError('That email and password do not match.', 401);
  setSessionCookie(cookies, r.sid, url.protocol === 'https:');
  return { ok: true };
}, { public: true });

on('POST', 'logout', async ({ cookies, user }) => {
  await signOut(cookies);
  await audit(user.email, 'Signed out');
  return { ok: true };
});

on('GET', 'me', async ({ user }) => ({ user }));

// ---- home ---------------------------------------------------------------------------------------------

on('GET', 'home', async () => {
  const [counts, newInquiries, drafts, latest] = await Promise.all([
    subs.counts(),
    inq.newCount(),
    draftCount().catch(() => 0),
    inq.listInquiries({ status: 'New' }),
  ]);
  return { subscribers: counts.subscribed, newInquiries, drafts, latest: latest.rows.slice(0, 5) };
});

// ---- the website's live Open sign (src/lib/openSign.ts) ------------------------------------------------

const signView = async () => {
  const sign = activeSign(await getSetting<Sign | null>('open_sign', null));
  return { sign, line: signLine(sign, HOURS)?.text ?? openLine(), until: sign ? clockAt(sign.until) : null };
};

on('GET', 'open-sign', signView);

on('POST', 'open-sign', async ({ body, user }) => {
  const state = String(body?.state ?? '');
  if (state === 'open' || state === 'closed') {
    const now = new Date();
    await setSetting('open_sign', { state, until: untilFor(state, HOURS, now), at: now.getTime(), by: user.email } satisfies Sign);
    await audit(user.email, state === 'open' ? 'Website sign: open now' : 'Website sign: closed today');
  } else if (state === 'auto') {
    await setSetting('open_sign', null);
    await audit(user.email, 'Website sign: regular hours');
  } else throw new UserError('Bad request.');
  return signView();
});

// ---- website ------------------------------------------------------------------------------------------

on('GET', 'website', async ({ url }) => {
  if (url.searchParams.get('refresh')) await syncLive(true);
  const items = await listItems();
  return {
    pages: EDITABLE.map((e) => {
      const it = items.find((i) => i.kind === 'page' && i.key === e.id);
      return { id: e.id, title: e.title, url: e.url, hasDraft: !!it?.hasDraft, publishedAt: it?.publishedAt ?? null, draftAt: it?.draftAt ?? null };
    }),
    shows: items.filter((i) => i.kind !== 'page'),
    today: today(),
  };
});

const kindOf = (k: string): Kind => {
  if (k !== 'exhibition' && k !== 'event' && k !== 'page') throw new UserError('Not found.', 404);
  return k;
};

on('GET', 'item/:kind/:key', async ({ parts }) => getItem(kindOf(parts[0]), parts[1]));
on('PUT', 'item/:kind/:key', async ({ parts, body, user }) => saveDraft(user, kindOf(parts[0]), parts[1], body?.form ?? {}, body?.baseDraftAt ?? null));
on('POST', 'item/:kind/:key/publish', async ({ parts, user }) => publish(user, kindOf(parts[0]), parts[1]));
on('POST', 'item/:kind/:key/discard', async ({ parts, user }) => (await discardDraft(user, kindOf(parts[0]), parts[1]), { ok: true }));
on('POST', 'item/:kind/:key/delete', async ({ parts, user, body }) => (await markDeleted(user, kindOf(parts[0]), parts[1], body?.on !== false), { ok: true }));
on('POST', 'item/:kind/:key/undelete', async ({ parts, user }) => {
  const kind = kindOf(parts[0]);
  if (kind === 'page') throw new UserError('Not found.', 404);
  await undeleteNew(user, kind, parts[1]);
  return { ok: true };
});
on('POST', 'item/:kind/:key/rename', async ({ parts, user, body }) => {
  const kind = kindOf(parts[0]);
  if (kind === 'page') throw new UserError('Pages keep their address.');
  return rename(user, kind, parts[1], String(body?.newKey ?? ''));
});
on('GET', 'item/:kind/:key/versions', async ({ parts }) => listVersions(kindOf(parts[0]), parts[1]));
on('POST', 'item/:kind/:key/restore', async ({ parts, user, body }) => (await restoreVersion(user, kindOf(parts[0]), parts[1], int(body?.versionId)), { ok: true }));
on('POST', 'new/:kind', async ({ parts, user, body }) => {
  const kind = kindOf(parts[0]);
  if (kind === 'page') throw new UserError('Pages cannot be added here.');
  return { key: await createItem(user, kind, String(body?.title ?? ''), String(body?.startDate ?? ''), body?.from ? String(body.from) : undefined) };
});
on('POST', 'preview', async ({ user }) => preview(user));
on('GET', 'deploy-status', async ({ url }) => deployStatus(url.searchParams.get('sha') ?? '', url.searchParams.get('target') === 'preview' ? 'preview' : 'main'));

on('POST', 'upload', async ({ request, user }) => {
  const len = Number(request.headers.get('content-length') ?? 0);
  if (len > 4.4 * 1024 * 1024) throw new UserError('That file is too large to upload (over 4 MB). Pictures are made smaller automatically; for a PDF, save a smaller copy.', 413);
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new UserError('Choose a file.');
  const name = String(form.get('name') ?? '');
  if (form.get('type') === 'pdf') return savePdf(file, name, user.email);
  return saveImage(file, String(form.get('folder') ?? 'pages'), name, user.email);
});

on('GET', 'file', async ({ url }) => {
  const f = await readForPanel(url.searchParams.get('path') ?? '', Number(url.searchParams.get('w')) || undefined);
  if (!f) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { 'Content-Type': f.mime, 'Cache-Control': 'private, max-age=86400' } });
});

// Exhibitions and events for the newsletter's "Insert from website".
on('GET', 'website-picker', async () => {
  const items = (await listItems()).filter((i) => i.kind !== 'page' && !i.deleted && !i.isNew);
  const rows = await q<{ kind: string; key: string; live: any }>(`SELECT kind, key, live FROM content WHERE kind IN ('exhibition','event') AND live IS NOT NULL`);
  const byKey = new Map(rows.map((r) => [`${r.kind}/${r.key}`, r.live]));
  // Upcoming and current first, then the most recent past ones.
  const rank = (s: string | null) => (s === 'past' ? 1 : 0);
  return items
    .sort((a, b) => rank(a.status) - rank(b.status) || b.startDate.localeCompare(a.startDate))
    .slice(0, 80)
    .map((i) => {
      const raw = byKey.get(`${i.kind}/${i.key}`) ?? {};
      const f = showToForm(raw, i.kind as 'exhibition' | 'event');
      return {
        kind: i.kind, key: i.key, title: i.title, dates: raw.reception && i.kind === 'event' ? raw.reception : i.dates, status: i.status,
        text: (f.description as string) ?? '', src: f.image?.src ?? '', alt: f.image?.alt ?? '', url: i.url,
      };
    });
});

// ---- mailing list -------------------------------------------------------------------------------------

on('GET', 'subscribers', async ({ url }) => {
  const p = url.searchParams;
  if (resend()) await pullSignupsIfStale().catch((e) => console.error('[resend] signups not pulled', e));
  const [list, counts, groups] = await Promise.all([
    subs.list({ search: p.get('search') ?? '', status: p.get('status') ?? '', group: Number(p.get('group')) || undefined, offset: Number(p.get('offset')) || 0 }),
    subs.counts(),
    subs.listGroups(),
  ]);
  return { ...list, counts, groups, dirty: await isDirty(), resend: !!resend() };
});
on('POST', 'subscribers', async ({ user, body }) => ({ id: await subs.addOne(user.email, body ?? {}, !!body?.force) }));
on('PUT', 'subscribers/:id', async ({ user, body, parts }) => (await subs.update(user.email, int(parts[0]), body ?? {}), { ok: true }));
on('POST', 'subscribers/delete', async ({ user, body }) => (await subs.remove(user.email, (body?.ids ?? []).map(int), !!body?.undo), { ok: true }));
on('GET', 'subscribers/export', async ({ user }) => {
  await audit(user.email, 'Exported mailing list');
  return download(await subs.exportCsv(), `holland-tunnel-mailing-list-${today()}.csv`);
});
on('GET', 'groups', async () => subs.listGroups());
on('POST', 'groups', async ({ user, body }) => (await subs.addGroup(user.email, String(body?.name ?? '')), { ok: true }));
on('PUT', 'groups/:id', async ({ user, body, parts }) => (await subs.renameGroup(user.email, int(parts[0]), String(body?.name ?? '')), { ok: true }));
on('POST', 'groups/:id/delete', async ({ user, parts }) => subs.deleteGroup(user.email, int(parts[0])));
on('POST', 'groups/restore', async ({ user, body }) => (await subs.restoreGroup(user.email, String(body?.name ?? ''), (body?.members ?? []).map(int)), { ok: true }));

const readImportFile = async (request: Request) => {
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File) || !file.size) throw new UserError('Choose the file you downloaded from Mailchimp.');
  if (file.size > 4.4 * 1024 * 1024) throw new UserError('That file is too large (over 4 MB). Export without extra columns, or split the list.', 413);
  return { files: subs.readUpload(file.name, new Uint8Array(await file.arrayBuffer())), form };
};
on('POST', 'import/preview', async ({ request }) => {
  const { files } = await readImportFile(request);
  return { files: subs.preview(files) };
});
on('POST', 'import', async ({ request, user }) => {
  const { files, form } = await readImportFile(request);
  const mappings = JSON.parse(String(form.get('mappings') ?? '{}'));
  const group = String(form.get('group') ?? '').trim() || undefined;
  const s = await subs.importFiles(user.email, files, mappings, group);
  return { imported: s.imported, duplicates: s.duplicates, suppressed: s.suppressed, invalid: s.invalid, notSubscribed: s.notSubscribed, report: subs.reportCsv(s) };
});
// Copies the list to Resend (sending service). The panel calls this until it answers done.
on('POST', 'mailing/sync', async ({ body }) => {
  if (!resend()) return { state: 'unavailable' };
  if (body?.check) {
    const s = await checkPush();
    return { state: typeof s === 'object' ? 'failed' : s, error: typeof s === 'object' ? s.failed : undefined };
  }
  await reconcile();
  const s = await startPush();
  return { state: s === 'done' || s === 'unavailable' ? s : 'running' };
});
on('GET', 'suppression', async ({ url }) => {
  const search = (url.searchParams.get('search') ?? '').toLowerCase();
  return q(`SELECT email, reason, created_at FROM suppression ${search ? 'WHERE email LIKE $1' : ''} ORDER BY created_at DESC LIMIT 200`, search ? [`%${search}%`] : []);
});

// ---- newsletters --------------------------------------------------------------------------------------

on('GET', 'newsletters', async () => {
  await nl.settleScheduled();
  return { newsletters: await nl.listNewsletters(), templates: nl.TEMPLATES.map(({ id, name, description }) => ({ id, name, description })) };
});
on('POST', 'newsletters', async ({ user, body }) => ({ id: await nl.createNewsletter(user.email, body?.template, body?.copyOf ? int(body.copyOf) : undefined) }));
on('GET', 'newsletters/:id', async ({ parts }) => {
  const n = await nl.getNewsletter(int(parts[0]));
  return { newsletter: n, groups: await subs.listGroups(), count: await nl.countRecipients(n.audience), resend: !!resend() };
});
on('PUT', 'newsletters/:id', async ({ user, parts, body }) => {
  const updatedAt = await nl.saveNewsletter(user.email, int(parts[0]), body ?? {});
  const n = await nl.getNewsletter(int(parts[0]));
  return { updatedAt, count: await nl.countRecipients(n.audience) };
});
on('GET', 'newsletters/:id/html', async ({ parts }) => {
  const n = await nl.getNewsletter(int(parts[0]));
  return new Response(nl.renderNewsletter(n, '#').html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
});
on('POST', 'newsletters/:id/test', async ({ user, parts, body }) => (await nl.sendTest(user.email, int(parts[0]), String(body?.to || user.email)), { ok: true }));
on('POST', 'newsletters/:id/send', async ({ user, parts, body }) => nl.startSend(user.email, int(parts[0]), body?.schedule ? String(body.schedule) : null));
on('POST', 'newsletters/:id/advance', async ({ parts }) => nl.advanceSend(int(parts[0])));
on('POST', 'newsletters/:id/cancel', async ({ user, parts }) => (await nl.cancelScheduled(user.email, int(parts[0])), { ok: true }));
on('POST', 'newsletters/:id/delete', async ({ user, parts, body }) => (await nl.deleteNewsletter(user.email, int(parts[0]), !!body?.undo), { ok: true }));
on('GET', 'newsletters/:id/stats', async ({ parts }) => nl.stats(int(parts[0])));
on('GET', 'newsletters/:id/versions', async ({ parts }) =>
  q(`SELECT id, label, created_at, created_by FROM versions WHERE kind = 'newsletter' AND key = $1 ORDER BY id DESC`, [String(int(parts[0]))]));
on('POST', 'newsletters/:id/restore', async ({ user, parts, body }) => {
  const id = int(parts[0]);
  const v = await q<{ data: any }>(`SELECT data FROM versions WHERE id = $1 AND kind = 'newsletter' AND key = $2`, [int(body?.versionId), String(id)]);
  if (!v[0]) throw new UserError('That version no longer exists.', 404);
  const cur = await nl.getNewsletter(id);
  await q(`INSERT INTO versions (kind, key, data, label, created_by) VALUES ('newsletter', $1, $2::jsonb, 'Before restoring an older version', $3)`, [
    String(id), JSON.stringify({ subject: cur.subject, preview: cur.preview, blocks: cur.blocks, audience: cur.audience }), user.email,
  ]);
  await nl.saveNewsletter(user.email, id, v[0].data);
  return { ok: true };
});

// ---- inquiries ----------------------------------------------------------------------------------------

on('GET', 'inquiries', async ({ url }) => {
  const p = url.searchParams;
  return {
    ...(await inq.listInquiries({ type: p.get('type') || undefined, status: p.get('status') || undefined, spam: p.get('spam') === '1', search: p.get('search') || undefined, offset: Number(p.get('offset')) || 0 })),
    types: inq.TYPE_LABELS,
    statuses: inq.STATUSES,
  };
});
on('GET', 'inquiries/export', async ({ user }) => {
  await audit(user.email, 'Exported inquiries');
  return download(await inq.exportInquiries(), `holland-tunnel-inquiries-${today()}.csv`);
});
on('GET', 'inquiries/:id', async ({ parts }) => ({ inquiry: await inq.getInquiry(int(parts[0])), types: inq.TYPE_LABELS, statuses: inq.STATUSES }));
on('POST', 'inquiries/:id/status', async ({ user, parts, body }) => ({ previous: await inq.setStatus(user, int(parts[0]), body?.status) }));
on('POST', 'inquiries/:id/spam', async ({ user, parts, body }) => (await inq.setSpam(user, int(parts[0]), body?.spam !== false), { ok: true }));
on('POST', 'inquiries/:id/note', async ({ user, parts, body }) => (await inq.addNote(user, int(parts[0]), String(body?.body ?? '')), { ok: true }));
on('POST', 'inquiries/:id/note/:nid/delete', async ({ user, parts }) => (await inq.deleteNote(user, int(parts[0]), int(parts[1])), { ok: true }));
on('POST', 'inquiries/:id/reply', async ({ user, parts, body }) => (await inq.reply(user, int(parts[0]), String(body?.body ?? '')), { ok: true }));
on('POST', 'inquiries/:id/delete', async ({ user, parts, body }) => (await inq.removeInquiry(user, int(parts[0]), !!body?.undo), { ok: true }));

// ---- settings (Owner) ---------------------------------------------------------------------------------

on('GET', 'settings', async () => ({
  notify: await inq.notifyAddresses(),
  users: await listUsers(),
  services: {
    database: !!env("DATABASE_URL") || 'local',
    email: !!resend(),
    publishing: isLocal() ? 'local' : !!env('GITHUB_TOKEN'),
    repo: repoName(),
    preview: env('PREVIEW_URL') ?? null,
    backups: env('BACKUP_REPO') ?? null,
    webhook: !!env('RESEND_WEBHOOK_SECRET'),
    turnstile: !!env('TURNSTILE_SECRET_KEY'),
  },
  lastBackup: (await q(`SELECT at, detail FROM audit WHERE action = 'Daily backup' ORDER BY id DESC LIMIT 1`))[0] ?? null,
}), { owner: true });
on('PUT', 'settings/notify', async ({ user, body }) => {
  const emails = (Array.isArray(body?.emails) ? body.emails : []).map((e: unknown) => String(e).trim().toLowerCase()).filter(Boolean);
  const bad = emails.find((e: string) => !subs.EMAIL_RE.test(e));
  if (bad) throw new UserError(`"${bad}" does not look like an email address.`);
  const prev = await getSetting<string[]>('notify_emails', []);
  await setSetting('notify_emails', emails.slice(0, 5));
  await audit(user.email, 'Changed notification addresses', emails.join(', '));
  return { previous: prev };
}, { owner: true });
on('POST', 'users', async ({ user, body, url }) => {
  const role = body?.role === 'owner' ? 'owner' : 'editor';
  await inviteUser(user, String(body?.email ?? ''), String(body?.name ?? ''), role, url.origin);
  return { ok: true };
}, { owner: true });
on('POST', 'users/:id/delete', async ({ user, parts }) => {
  const u = await removeUser(user, int(parts[0]));
  return { removed: u };
}, { owner: true });
on('GET', 'audit', async ({ url }) => q(`SELECT at, who, action, detail FROM audit ORDER BY id DESC LIMIT 100 OFFSET $1`, [Number(url.searchParams.get('offset')) || 0]), { owner: true });
on('POST', 'backup', async ({ user }) => {
  const where = await runBackup();
  await audit(user.email, 'Backup made by hand', where);
  return { where };
}, { owner: true });

// ---- dispatch -----------------------------------------------------------------------------------------

const handle: APIRoute = async (ctx) => {
  const path = (ctx.params.path ?? '').replace(/\/$/, '');
  const method = ctx.request.method;
  const route = routes.find((r) => r.method === method && r.pattern.test(path));
  if (!route) return json({ error: 'Not found.' }, 404);
  try {
    if (method !== 'GET') {
      // CSRF: our own script sends this header; a form or script on another site cannot.
      if (ctx.request.headers.get('x-htg-admin') !== '1') return json({ error: 'Forbidden.' }, 403);
      const origin = ctx.request.headers.get('origin');
      if (origin && origin !== ctx.url.origin) return json({ error: 'Forbidden.' }, 403);
    }
    let user: User | null = null;
    if (!route.public) {
      user = await userFromCookie(ctx.cookies);
      if (!user) return json({ error: 'Please sign in again.', signin: true }, 401);
      if (route.owner && user.role !== 'owner') return json({ error: 'Only the owner can do this.' }, 403);
    }
    const isJson = (ctx.request.headers.get('content-type') ?? '').includes('application/json');
    const body = isJson ? await ctx.request.json().catch(() => ({})) : null;
    const parts = path.match(route.pattern)!.slice(1).map(decodeURIComponent);
    const out = await route.handler({ ...ctx, user: user!, body, parts, url: ctx.url } as Ctx);
    return out instanceof Response ? out : json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, e.status);
    console.error(`[admin] ${method} ${path}`, e);
    return json({ error: 'Something went wrong on the server. Your work is saved; please try again in a moment.' }, 500);
  }
};

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
