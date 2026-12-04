// Website content: drafts, versions, publishing.
//
// Every editable thing is an "item": an exhibition or event (src/content/shows/<key>.json) or a page
// file (src/data/..., listed in src/data/editable.ts). For each item the database keeps:
//   live  - what is published (a mirror of the file in the repository, refreshed from GitHub)
//   draft - unpublished changes (null when there are none); {__deleted: true} marks a pending removal
// Save keeps a draft. Publish writes the draft to the repository in one commit; Vercel rebuilds the site.
// The last 20 versions of each item are kept, and restoring a version is itself undoable.
import { EDITABLE, validateEditable } from '../../data/editable';
import type { Field, FieldSection } from '../../lib/fields';
import { todayNY } from '../../lib/onview';
import { audit, one, q } from './db';
import { commit, deployedCommit, isDeployed, isLocal, listFiles, readBlob, readFile, type FileChange } from './repo';
import { sanitizeByFields } from './sanitize';
import {
  EVENT_FORM, EXHIBITION_FORM, formToShow, isEventType, showStatus, showToForm, slugFor, validateShow,
  type Raw, type ShowKind,
} from './showForms';
import { env, siteUrl } from './env';
import type { User } from './auth';

export type Kind = ShowKind | 'page';
export const KINDS: Kind[] = ['exhibition', 'event', 'page'];
const SHOWS_DIR = 'src/content/shows';
const MAX_VERSIONS = 20;

interface Row {
  kind: Kind;
  key: string;
  live: Raw | null;
  live_sha: string | null;
  draft: Raw | null;
  draft_at: string | null;
  draft_by: string | null;
  published_at: string | null;
  published_by: string | null;
}

export class UserError extends Error {
  status: number;
  constructor(msg: string, status = 400) {
    super(msg);
    this.status = status;
  }
}

const page = (key: string) => EDITABLE.find((e) => e.id === key);
export const pathFor = (kind: Kind, key: string) => (kind === 'page' ? page(key)!.path : `${SHOWS_DIR}/${key}.json`);
export const urlFor = (kind: Kind, key: string) =>
  kind === 'page' ? page(key)!.url : `/${kind === 'event' ? 'events' : 'exhibitions'}/${key}`;
const listingUrl = (kind: Kind) => (kind === 'event' ? '/events' : '/exhibitions');
export const formFor = (kind: Kind, key: string): FieldSection[] =>
  kind === 'page' ? page(key)!.sections : kind === 'event' ? EVENT_FORM : EXHIBITION_FORM;
const allFields = (sections: FieldSection[]): Field[] => sections.flatMap((s) => s.fields);
const validKey = (key: string) => /^[a-z0-9][a-z0-9-]{0,80}$/.test(key);
const json = (data: unknown) => Buffer.from(JSON.stringify(data, null, 2) + '\n');

/** Keys in the order of the file as it is now (the database does not keep key order), so a published
 *  change shows up in the history as just that change. New keys go at the end. */
function orderLike(data: unknown, like: unknown): unknown {
  if (Array.isArray(data)) return data.map((d, i) => orderLike(d, Array.isArray(like) ? like[i] ?? like[0] : undefined));
  if (!data || typeof data !== 'object') return data;
  const o = data as Raw;
  const tpl = like && typeof like === 'object' && !Array.isArray(like) ? Object.keys(like as Raw) : [];
  const keys = [...tpl.filter((k) => k in o), ...Object.keys(o).filter((k) => !tpl.includes(k))];
  return Object.fromEntries(keys.map((k) => [k, orderLike(o[k], (like as Raw | undefined)?.[k])]));
}
async function fileJson(path: string, data: unknown, kind: Kind) {
  const cur = await readFile(path).catch(() => null);
  let like: unknown = cur ? JSON.parse(cur.toString('utf8')) : undefined;
  if (!like && kind !== 'page') like = formToShow(showToForm(data as Raw, kind), kind, data as Raw); // site key order
  return json(orderLike(data, like));
}
/** Equal content, ignoring key order (Postgres jsonb does not keep the order keys were written in). */
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as any)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

// ---- keeping `live` in step with the repository ------------------------------------------------------

let lastSync = 0;
let syncing: Promise<void> | null = null;

/** Refreshes `live` from the repository (only files that changed since last time). */
export async function syncLive(force = false) {
  if (!force && Date.now() - lastSync < 20_000) return;
  syncing ??= doSync().finally(() => {
    syncing = null;
    lastSync = Date.now();
  });
  await syncing;
}

async function doSync() {
  const rows = await q<Row>('SELECT kind, key, live_sha, draft IS NOT NULL AS has_draft FROM content');
  const byKey = new Map(rows.map((r) => [`${r.kind}/${r.key}`, r as Row & { has_draft: boolean }]));
  const seen = new Set<string>();
  const load = async (path: string, sha: string) => JSON.parse(((isLocal() ? await readFile(path) : await readBlob(sha)) ?? '').toString('utf8'));

  const files = await listFiles(SHOWS_DIR);
  const showFiles = files.filter((f) => f.path.endsWith('.json'));
  await Promise.all(
    showFiles.map(async (f) => {
      const key = f.path.slice(SHOWS_DIR.length + 1, -5);
      const known = byKey.get(`exhibition/${key}`) ?? byKey.get(`event/${key}`);
      if (known?.live_sha === f.sha) {
        seen.add(`${known.kind}/${key}`);
        return;
      }
      const data = await load(f.path, f.sha);
      const kind: ShowKind = isEventType(data.type) ? 'event' : 'exhibition';
      seen.add(`${kind}/${key}`);
      await upsertLive(kind, key, data, f.sha);
      // A show that changed between exhibition and event: drop the other row unless it holds a draft.
      const other = kind === 'event' ? 'exhibition' : 'event';
      await q('DELETE FROM content WHERE kind = $1 AND key = $2 AND draft IS NULL', [other, key]);
    }),
  );

  const dataFiles = new Map((await listFiles('src/data')).map((f) => [f.path, f.sha]));
  for (const e of EDITABLE) {
    const sha = dataFiles.get(e.path);
    seen.add(`page/${e.id}`);
    if (!sha || byKey.get(`page/${e.id}`)?.live_sha === sha) continue;
    await upsertLive('page', e.id, await load(e.path, sha), sha);
  }

  // Files removed outside the panel: forget them, unless there is unpublished work.
  for (const r of rows)
    if (!seen.has(`${r.kind}/${r.key}`) && r.live_sha) {
      if ((r as any).has_draft) await q('UPDATE content SET live = NULL, live_sha = NULL WHERE kind = $1 AND key = $2', [r.kind, r.key]);
      else await q('DELETE FROM content WHERE kind = $1 AND key = $2', [r.kind, r.key]);
    }
}

async function upsertLive(kind: Kind, key: string, data: Raw, sha: string) {
  await q(
    `INSERT INTO content (kind, key, live, live_sha) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (kind, key) DO UPDATE SET live = EXCLUDED.live, live_sha = EXCLUDED.live_sha`,
    [kind, key, JSON.stringify(data), sha],
  );
  // A draft identical to what is now live is not a change any more.
  await q('UPDATE content SET draft = NULL WHERE kind = $1 AND key = $2 AND draft = live', [kind, key]);
}

async function getRow(kind: Kind, key: string): Promise<Row> {
  if (!KINDS.includes(kind) || (kind === 'page' ? !page(key) : !validKey(key))) throw new UserError('Not found.', 404);
  await syncLive();
  const r = await one<Row>('SELECT * FROM content WHERE kind = $1 AND key = $2', [kind, key]);
  if (!r) throw new UserError('This item does not exist (it may have been removed).', 404);
  return r;
}

// ---- reading ------------------------------------------------------------------------------------------

export interface ListItem {
  kind: Kind;
  key: string;
  title: string;
  dates: string;
  startDate: string;
  status: 'upcoming' | 'current' | 'past' | null;
  image: string | null;
  hasDraft: boolean;
  isNew: boolean;
  deleted: boolean;
  draftAt: string | null;
  publishedAt: string | null;
  url: string;
}

export async function listItems(): Promise<ListItem[]> {
  await syncLive();
  const rows = await q<Row>('SELECT * FROM content ORDER BY kind, key');
  const today = todayNY();
  return rows.map((r) => {
    const deleted = !!r.draft?.__deleted;
    const d: Raw = (!deleted && r.draft) || r.live || {};
    const isPage = r.kind === 'page';
    return {
      kind: r.kind,
      key: r.key,
      title: isPage ? page(r.key)?.title ?? r.key : d.title ?? r.key,
      dates: isPage ? '' : d.dates ?? '',
      startDate: isPage ? '' : d.startDate ?? '',
      status: isPage ? null : showStatus(d, today),
      image: isPage ? null : d.image ? String(d.image).replace('../../assets/', '') : null,
      hasDraft: !!r.draft,
      isNew: !r.live,
      deleted,
      draftAt: r.draft_at,
      publishedAt: r.published_at,
      url: urlFor(r.kind, r.key),
    };
  });
}

export async function getItem(kind: Kind, key: string) {
  const r = await getRow(kind, key);
  const deleted = !!r.draft?.__deleted;
  const raw = (!deleted && r.draft) || r.live || {};
  const form = kind === 'page' ? raw : showToForm(raw, kind);
  const problems = kind === 'page' ? validateEditable(key, raw) : validateShow(raw, kind);
  return {
    kind,
    key,
    title: kind === 'page' ? page(key)!.title : raw.title ?? key,
    sections: formFor(kind, key),
    form,
    hasDraft: !!r.draft,
    deleted,
    isNew: !r.live,
    draftAt: r.draft_at,
    draftBy: r.draft_by,
    publishedAt: r.published_at,
    publishedBy: r.published_by,
    url: urlFor(kind, key),
    status: kind === 'page' ? null : showStatus(raw, todayNY()),
    problems,
  };
}

// ---- saving -------------------------------------------------------------------------------------------

/** Saves the form as the draft. Returns the new draft time. */
export async function saveDraft(user: User, kind: Kind, key: string, form: Raw, baseDraftAt: string | null) {
  const r = await getRow(kind, key);
  if (r.draft?.__deleted) throw new UserError('This item is marked for removal. Undo the removal first.', 409);
  if (r.draft_at && r.draft_by && r.draft_by !== user.email && baseDraftAt && new Date(r.draft_at) > new Date(baseDraftAt))
    throw new UserError(`${r.draft_by} changed this at the same time. Reload the page to see their changes before you continue.`, 409);
  const raw =
    kind === 'page'
      ? sanitizeByFields(form, allFields(formFor(kind, key)))
      : formToShow(form, kind, r.draft ?? r.live ?? {});
  const draft = r.live && same(raw, r.live) ? null : raw;
  const row = await one<{ draft_at: string }>(
    `UPDATE content SET draft = $3::jsonb, draft_at = now(), draft_by = $4 WHERE kind = $1 AND key = $2 RETURNING draft_at`,
    [kind, key, draft === null ? null : JSON.stringify(draft), user.email],
  );
  // A version every 10 minutes of editing, so there is always something recent to go back to.
  if (draft) {
    const last = await one<{ recent: boolean }>(
      `SELECT created_at > now() - interval '10 minutes' AS recent FROM versions WHERE kind = $1 AND key = $2 ORDER BY id DESC LIMIT 1`,
      [kind, key],
    );
    if (!last?.recent) await addVersion(kind, key, draft, 'Draft', user.email);
  }
  return { draftAt: row!.draft_at, hasDraft: !!draft, problems: kind === 'page' ? validateEditable(key, raw) : validateShow(raw, kind) };
}

async function addVersion(kind: Kind, key: string, data: Raw | null, label: string, who: string) {
  await q('INSERT INTO versions (kind, key, data, label, created_by) VALUES ($1, $2, $3::jsonb, $4, $5)', [
    kind, key, JSON.stringify(data), label, who,
  ]);
  await q(
    `DELETE FROM versions WHERE kind = $1 AND key = $2 AND id NOT IN
       (SELECT id FROM versions WHERE kind = $1 AND key = $2 ORDER BY id DESC LIMIT ${MAX_VERSIONS})`,
    [kind, key],
  );
}

export const listVersions = (kind: Kind, key: string) =>
  q<{ id: number; label: string; created_at: string; created_by: string }>(
    'SELECT id, label, created_at, created_by FROM versions WHERE kind = $1 AND key = $2 ORDER BY id DESC',
    [kind, key],
  );

/** Puts an old version back as the draft. The current state is saved as a version first, so this can
 *  be undone by restoring that one. */
export async function restoreVersion(user: User, kind: Kind, key: string, versionId: number) {
  const r = await getRow(kind, key);
  const v = await one<{ data: Raw; created_at: string }>('SELECT data, created_at FROM versions WHERE id = $1 AND kind = $2 AND key = $3', [versionId, kind, key]);
  if (!v) throw new UserError('That version no longer exists.', 404);
  await addVersion(kind, key, r.draft ?? r.live, 'Before restoring an older version', user.email);
  const draft = r.live && same(v.data, r.live) ? null : v.data;
  await q(`UPDATE content SET draft = $3::jsonb, draft_at = now(), draft_by = $4 WHERE kind = $1 AND key = $2`, [
    kind, key, draft === null ? null : JSON.stringify(draft), user.email,
  ]);
  await audit(user.email, 'Restored a version', `${kind} ${key} (version from ${v.created_at})`);
}

/** Throws away unpublished changes (kept as a version, so it can be undone). */
export async function discardDraft(user: User, kind: Kind, key: string) {
  const r = await getRow(kind, key);
  if (!r.draft) return;
  await addVersion(kind, key, r.draft, 'Changes thrown away', user.email);
  if (!r.live) await q('DELETE FROM content WHERE kind = $1 AND key = $2', [kind, key]);
  else await q('UPDATE content SET draft = NULL, draft_at = now(), draft_by = $3 WHERE kind = $1 AND key = $2', [kind, key, user.email]);
  await audit(user.email, 'Threw away unpublished changes', `${kind} ${key}`);
}

/** Brings back an unpublished draft that was deleted (Undo), from its last version. */
export async function undeleteNew(user: User, kind: ShowKind, key: string) {
  if (!validKey(key)) throw new UserError('Not found.', 404);
  const v = await one<{ data: Raw }>('SELECT data FROM versions WHERE kind = $1 AND key = $2 ORDER BY id DESC LIMIT 1', [kind, key]);
  if (!v?.data) throw new UserError('Nothing to bring back.', 404);
  await q(
    `INSERT INTO content (kind, key, live, draft, draft_at, draft_by) VALUES ($1, $2, NULL, $3::jsonb, now(), $4) ON CONFLICT (kind, key) DO NOTHING`,
    [kind, key, JSON.stringify(v.data), user.email],
  );
  await audit(user.email, 'Brought back a deleted draft', `${kind} ${key}`);
}

/** Marks a show for removal from the website (happens on Publish; undo before that). */
export async function markDeleted(user: User, kind: Kind, key: string, on: boolean) {
  const r = await getRow(kind, key);
  if (kind === 'page') throw new UserError('Pages cannot be removed.');
  if (on) {
    if (!r.live) return discardDraft(user, kind, key);
    if (r.draft) await addVersion(kind, key, r.draft, 'Before removal', user.email);
    await q(`UPDATE content SET draft = '{"__deleted":true}'::jsonb, draft_at = now(), draft_by = $3 WHERE kind = $1 AND key = $2`, [kind, key, user.email]);
  } else {
    const last = await one<{ data: Raw }>(`SELECT data FROM versions WHERE kind = $1 AND key = $2 AND label = 'Before removal' ORDER BY id DESC LIMIT 1`, [kind, key]);
    await q('UPDATE content SET draft = $3::jsonb, draft_at = now() WHERE kind = $1 AND key = $2', [kind, key, last?.data ? JSON.stringify(last.data) : null]);
  }
  await audit(user.email, on ? 'Marked for removal' : 'Undid removal', `${kind} ${key}`);
}

/** A new exhibition or event, empty or copied from another ("Duplicate"). Returns its key. */
export async function createItem(user: User, kind: ShowKind, title: string, startDate: string, fromKey?: string) {
  if (!title.trim()) throw new UserError('Give it a title.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) throw new UserError('Choose a date.');
  await syncLive();
  let base: Raw = {};
  if (fromKey) {
    const src = await one<Row>('SELECT * FROM content WHERE kind = $1 AND key = $2', [kind, fromKey]);
    if (!src) throw new UserError('The item to copy was not found.', 404);
    base = structuredClone((!src.draft?.__deleted && src.draft) || src.live || {});
  }
  const form = { ...showToForm(base, kind), title: title.trim(), startDate };
  if (kind === 'exhibition' && fromKey) {
    // Same length of run as the original.
    const len = base.endDate && base.startDate ? Date.parse(base.endDate) - Date.parse(base.startDate) : 0;
    (form as Raw).endDate = len > 0 ? new Date(Date.parse(startDate) + len).toISOString().slice(0, 10) : '';
    (form as Raw).dates = '';
  }
  const raw = formToShow(form, kind, fromKey ? { ...base, dates: undefined } : {});
  let key = slugFor(title, startDate.slice(0, 4));
  const taken = new Set((await q<{ key: string }>(`SELECT key FROM content WHERE kind IN ('exhibition','event')`)).map((r) => r.key));
  for (let i = 2; taken.has(key); i++) key = `${slugFor(title, startDate.slice(0, 4))}-${i}`;
  await q(`INSERT INTO content (kind, key, live, draft, draft_at, draft_by) VALUES ($1, $2, NULL, $3::jsonb, now(), $4)`, [
    kind, key, JSON.stringify(raw), user.email,
  ]);
  await addVersion(kind, key, raw, fromKey ? `Copied from ${fromKey}` : 'Created', user.email);
  await audit(user.email, fromKey ? 'Duplicated' : 'Created', `${kind} ${key}${fromKey ? ` from ${fromKey}` : ''}`);
  return key;
}

// ---- publishing ---------------------------------------------------------------------------------------

/** Uploaded files (images, PDFs) the data refers to that are not in the repository yet. */
async function pendingUploads(datas: Raw[]): Promise<FileChange[]> {
  const ups = await q<{ path: string; data: Buffer }>('SELECT path, data FROM uploads WHERE published_at IS NULL');
  const text = datas.map((d) => JSON.stringify(d)).join('\n');
  return ups
    .filter((u) => {
      const refs = u.path.startsWith('src/assets/')
        ? [u.path.replace('src/assets/', ''), u.path.replace('src/', '../../')]
        : [u.path.replace(/^public/, '')];
      return refs.some((r) => text.includes(`"${r}"`));
    })
    .map((u) => ({ path: u.path, content: Buffer.from(u.data) }));
}

async function redirectsWith(add: Record<string, string>): Promise<FileChange> {
  const cur: Record<string, string> = JSON.parse((await readFile('redirects.json'))?.toString('utf8') ?? '{}');
  // Point existing redirects straight at the new address (no chains), then add the new ones.
  for (const [from, to] of Object.entries(cur)) if (add[to]) cur[from] = add[to];
  for (const [from, to] of Object.entries(add)) if (from !== to) cur[from] = to;
  for (const [from, to] of Object.entries(cur)) if (from === to) delete cur[from];
  return { path: 'redirects.json', content: json(cur) };
}

export async function publish(user: User, kind: Kind, key: string) {
  const r = await getRow(kind, key);
  if (!r.draft) throw new UserError('There are no changes to publish.');
  const changes: FileChange[] = [];
  let message: string;
  const title = kind === 'page' ? page(key)!.title : (r.draft.title ?? r.live?.title ?? key);
  if (r.draft.__deleted) {
    changes.push({ path: pathFor(kind, key), content: null });
    // Old links to a removed show land on the list of shows instead of a missing page.
    changes.push(await redirectsWith({ [urlFor(kind, key)]: listingUrl(kind) }));
    // Artist profiles that list the show must stop pointing at it, or the site will not build.
    changes.push(...(await artistRefsChange(key, null)));
    message = `Remove ${kind} "${title}"`;
  } else {
    const problems = kind === 'page' ? validateEditable(key, r.draft) : validateShow(r.draft, kind);
    if (problems.length) throw new UserError(`Please fix this first: ${problems.join(' ')}`, 422);
    changes.push({ path: pathFor(kind, key), content: await fileJson(pathFor(kind, key), r.draft, kind) });
    changes.push(...(await pendingUploads([r.draft])));
    message = `${r.live ? 'Update' : 'Add'} ${kind === 'page' ? '' : kind + ' '}"${title}"`;
  }
  const sha = await commit(changes, message, 'main', user.email);
  for (const c of changes) if (c.path.startsWith('src/assets/') || c.path.startsWith('public/')) await q('UPDATE uploads SET published_at = now() WHERE path = $1', [c.path]);
  if (r.draft.__deleted) {
    await addVersion(kind, key, r.live, 'Removed from the website', user.email);
    await q('DELETE FROM content WHERE kind = $1 AND key = $2', [kind, key]);
  } else {
    await addVersion(kind, key, r.draft, 'Published', user.email);
    await q(
      `UPDATE content SET live = draft, draft = NULL, live_sha = NULL, published_at = now(), published_by = $3 WHERE kind = $1 AND key = $2`,
      [kind, key, user.email],
    );
  }
  await q('INSERT INTO publishes (sha, target, summary, created_by) VALUES ($1, $2, $3, $4)', [sha, 'main', message, user.email]);
  await audit(user.email, 'Published', message);
  lastSync = 0;
  return { sha, url: r.draft.__deleted ? listingUrl(kind) : urlFor(kind, key) };
}

/** Rewrites artist profiles that list show `from`: to `to`, or removes it (to = null). */
async function artistRefsChange(from: string, to: string | null): Promise<FileChange[]> {
  const out: FileChange[] = [];
  const files = await listFiles('src/content/artists');
  for (const f of files) {
    if (!f.path.endsWith('.json')) continue;
    const buf = isLocal() ? await readFile(f.path) : await readBlob(f.sha);
    const text = buf!.toString('utf8');
    if (!text.includes(`"${from}"`)) continue;
    const a = JSON.parse(text);
    if (!Array.isArray(a.shows) || !a.shows.includes(from)) continue;
    a.shows = to ? a.shows.map((s: string) => (s === from ? to : s)) : a.shows.filter((s: string) => s !== from);
    out.push({ path: f.path, content: json(a) });
  }
  return out;
}

/** Changes the web address of a published show. The old address redirects to the new one. Published
 *  at once (with the published content only; any draft moves along unchanged). */
export async function rename(user: User, kind: ShowKind, key: string, newKey: string) {
  newKey = newKey.trim().toLowerCase();
  if (!validKey(newKey)) throw new UserError('Use lowercase letters, numbers and dashes only, for example "spring-salon-2027".');
  const r = await getRow(kind, key);
  if (await one('SELECT 1 FROM content WHERE key = $1 AND kind IN (\'exhibition\',\'event\')', [newKey]))
    throw new UserError('Another show already uses that address.');
  if (!r.live) {
    // Never published: nothing to redirect, just move the draft.
    await q('UPDATE content SET key = $3 WHERE kind = $1 AND key = $2', [kind, key, newKey]);
    await q('UPDATE versions SET key = $3 WHERE kind = $1 AND key = $2', [kind, key, newKey]);
    return { sha: null, url: urlFor(kind, newKey) };
  }
  const changes: FileChange[] = [
    { path: pathFor(kind, newKey), content: await fileJson(pathFor(kind, key), r.live, kind) },
    { path: pathFor(kind, key), content: null },
    await redirectsWith({ [urlFor(kind, key)]: urlFor(kind, newKey) }),
    ...(await artistRefsChange(key, newKey)),
  ];
  const message = `Change web address ${urlFor(kind, key)} -> ${urlFor(kind, newKey)}`;
  const sha = await commit(changes, message, 'main', user.email);
  await q('UPDATE content SET key = $3, live_sha = NULL WHERE kind = $1 AND key = $2', [kind, key, newKey]);
  await q('UPDATE versions SET key = $3 WHERE kind = $1 AND key = $2', [kind, key, newKey]);
  await q('INSERT INTO publishes (sha, target, summary, created_by) VALUES ($1, $2, $3, $4)', [sha, 'main', message, user.email]);
  await audit(user.email, 'Changed web address', message);
  lastSync = 0;
  return { sha, url: urlFor(kind, newKey) };
}

// ---- preview ------------------------------------------------------------------------------------------

export const previewBase = () => env('PREVIEW_URL') ?? null;

/** Builds a private preview of the website with every unpublished change. */
export async function preview(user: User) {
  if (isLocal()) return { sha: 'local', base: null as string | null };
  const base = previewBase();
  if (!base) throw new UserError('Preview is not set up yet (PREVIEW_URL). Ask your developer.');
  const rows = await q<Row>('SELECT * FROM content WHERE draft IS NOT NULL');
  const changes: FileChange[] = [];
  const datas: Raw[] = [];
  for (const r of rows) {
    if (r.draft!.__deleted) continue;
    if (r.kind !== 'page' && (validateShow(r.draft!, r.kind).length || !r.draft!.title)) continue;
    if (r.kind === 'page' && validateEditable(r.key, r.draft).length) continue;
    changes.push({ path: pathFor(r.kind, r.key), content: await fileJson(pathFor(r.kind, r.key), r.draft, r.kind) });
    datas.push(r.draft!);
  }
  changes.push(...(await pendingUploads(datas)));
  if (!changes.length) throw new UserError('There are no unpublished changes to preview.');
  const sha = await commit(changes, `Preview (${user.email})`, 'preview');
  await q('INSERT INTO publishes (sha, target, summary, created_by) VALUES ($1, $2, $3, $4)', [sha, 'preview', 'Preview', user.email]);
  return { sha, base };
}

/** Whether a publish (or preview) is live yet. */
export async function deployStatus(sha: string, target: 'main' | 'preview') {
  if (isLocal()) return { live: true };
  const base = target === 'main' ? siteUrl() : previewBase();
  if (!base) return { live: false };
  const live = await isDeployed(sha, await deployedCommit(base));
  if (live && target === 'main') await q('UPDATE publishes SET live_at = COALESCE(live_at, now()) WHERE sha = $1', [sha]);
  return { live };
}

/** Number of items with unpublished changes (for the Website screen). */
export const draftCount = async () => Number((await one<{ n: string }>('SELECT count(*)::text n FROM content WHERE draft IS NOT NULL'))?.n ?? 0);
