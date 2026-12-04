// The mailing list. The database is the list of record (so it can always be exported and taken
// elsewhere); Resend gets a copy for sending (see resendSync.ts).
//
// Mailchimp import: the export ZIP holds one CSV per status. Subscribed contacts are imported.
// Unsubscribed and cleaned addresses go on the suppression list, which nothing ever emails.
import { unzipSync, strFromU8 } from 'fflate';
import { audit, one, q } from './db';
import { parseCsv, toCsv } from './csv';
import { UserError } from './content';
import { markDirty } from './resendSync';

export type Status = 'subscribed' | 'unsubscribed' | 'bounced';
export const EMAIL_RE = /^[^@\s"<>,;()]+@[^@\s"<>,;()]+\.[a-z]{2,}$/i;
export const norm = (e: string) => e.trim().toLowerCase();

// ---- reading an upload -----------------------------------------------------------------------------

export type FileKind = 'subscribed' | 'unsubscribed' | 'cleaned' | 'nonsubscribed' | 'other';
export interface ParsedFile {
  name: string;
  kind: FileKind;
  header: string[];
  rows: string[][];
}
export interface Mapping {
  email: number;
  first: number;
  last: number;
  tags: number;
}

const kindOf = (name: string): FileKind => {
  const n = name.toLowerCase().split('/').pop()!;
  if (n.startsWith('unsubscribed')) return 'unsubscribed';
  if (n.startsWith('cleaned')) return 'cleaned';
  if (n.startsWith('nonsubscribed') || n.startsWith('non_subscribed') || n.startsWith('transactional')) return 'nonsubscribed';
  if (n.startsWith('subscribed') || n.startsWith('members')) return 'subscribed';
  return 'other';
};

export function readUpload(name: string, bytes: Uint8Array): ParsedFile[] {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const files: { name: string; text: string }[] = [];
  if (isZip) {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(bytes);
    } catch {
      throw new UserError('That ZIP file could not be opened. Try downloading the export from Mailchimp again.');
    }
    for (const [n, data] of Object.entries(entries))
      if (n.toLowerCase().endsWith('.csv') && !n.includes('__MACOSX')) files.push({ name: n, text: strFromU8(data) });
    if (!files.length) throw new UserError('The ZIP file has no CSV files in it.');
  } else files.push({ name, text: new TextDecoder().decode(bytes) });
  return files.map((f) => {
    const all = parseCsv(f.text);
    const [header = [], ...rows] = all;
    const k = kindOf(f.name);
    // A single plain CSV (not from a Mailchimp ZIP) is treated as a list of subscribers.
    return { name: f.name.split('/').pop()!, kind: k === 'other' ? 'subscribed' : k, header: header.map((h) => h.trim()), rows };
  });
}

/** Finds the email, first name, last name and tags columns by their headings. -1 = not found. */
export function guessMapping(header: string[]): Mapping {
  const find = (...names: RegExp[]) => header.findIndex((h) => names.some((r) => r.test(h.trim())));
  let email = find(/^e-?mail( address)?$/i, /e-?mail/i);
  if (email === -1) email = -1;
  return {
    email,
    first: find(/^first( name)?$/i, /^given name$/i, /^fname$/i, /first/i),
    last: find(/^last( name)?$/i, /^surname$/i, /^family name$/i, /^lname$/i, /last name/i),
    tags: find(/^tags$/i, /^groups?$/i, /^lists?$/i),
  };
}

/** Mailchimp writes tags as "Press","Artists" inside one cell; other lists use commas or semicolons. */
export const splitTags = (s: string) =>
  (s.match(/"[^"]*"|[^,;]+/g) ?? []).map((t) => t.replace(/^"|"$/g, '').trim()).filter(Boolean).slice(0, 20);

export function preview(files: ParsedFile[]) {
  return files.map((f) => {
    const mapping = guessMapping(f.header);
    return {
      name: f.name,
      kind: f.kind,
      header: f.header,
      mapping,
      count: f.rows.length,
      sample: f.rows.slice(0, 10),
    };
  });
}

// ---- importing --------------------------------------------------------------------------------------

export interface ImportSummary {
  imported: number;
  duplicates: number;
  suppressed: number;
  invalid: number;
  notSubscribed: number;
  report: [email: string, result: string, detail: string][];
}

export async function importFiles(who: string, files: ParsedFile[], mappings: Record<string, Mapping>, extraGroup?: string): Promise<ImportSummary> {
  const s: ImportSummary = { imported: 0, duplicates: 0, suppressed: 0, invalid: 0, notSubscribed: 0, report: [] };
  const existing = new Map((await q<{ id: number; email: string; status: Status }>('SELECT id, email, status FROM subscribers WHERE deleted_at IS NULL')).map((r) => [r.email, r]));
  const suppressed = new Set((await q<{ email: string }>('SELECT email FROM suppression')).map((r) => r.email));

  // 1. Unsubscribed and cleaned first, so the same address in two files is never imported.
  const supp: { email: string; reason: string }[] = [];
  for (const f of files.filter((f) => f.kind === 'unsubscribed' || f.kind === 'cleaned')) {
    const m = mappings[f.name] ?? guessMapping(f.header);
    for (const row of f.rows) {
      const email = norm(row[m.email] ?? '');
      if (!EMAIL_RE.test(email)) continue;
      const reason = f.kind === 'cleaned' ? 'Cleaned in Mailchimp (address bounced)' : 'Unsubscribed in Mailchimp';
      if (!suppressed.has(email)) supp.push({ email, reason });
      suppressed.add(email);
      s.suppressed++;
      s.report.push([email, 'Suppressed', reason]);
    }
  }
  if (supp.length) {
    await q(`INSERT INTO suppression (email, reason) SELECT * FROM unnest($1::text[], $2::text[]) ON CONFLICT (email) DO NOTHING`, [
      supp.map((x) => x.email), supp.map((x) => x.reason),
    ]);
    // Anyone on the list who is now suppressed stops receiving newsletters.
    await q(`UPDATE subscribers SET status = 'unsubscribed', updated_at = now() WHERE email = ANY($1::text[]) AND status = 'subscribed'`, [supp.map((x) => x.email)]);
  }

  // 2. Subscribed contacts.
  const add = new Map<string, { first: string; last: string; tags: string[] }>();
  const tagsForExisting: { email: string; tags: string[] }[] = [];
  for (const f of files) {
    if (f.kind === 'nonsubscribed') {
      s.notSubscribed += f.rows.length;
      for (const row of f.rows) s.report.push([norm(row[guessMapping(f.header).email] ?? ''), 'Skipped', 'Never subscribed in Mailchimp']);
      continue;
    }
    if (f.kind !== 'subscribed') continue;
    const m = mappings[f.name] ?? guessMapping(f.header);
    if (m.email < 0) throw new UserError(`Choose which column holds the email address in ${f.name}.`);
    for (const row of f.rows) {
      const raw = (row[m.email] ?? '').trim();
      const email = norm(raw);
      const tags = [...(m.tags >= 0 ? splitTags(row[m.tags] ?? '') : []), ...(extraGroup ? [extraGroup] : [])];
      if (!EMAIL_RE.test(email)) {
        s.invalid++;
        s.report.push([raw, 'Skipped', 'Not a valid email address']);
      } else if (suppressed.has(email)) {
        s.suppressed++;
        s.report.push([email, 'Suppressed', 'On the do-not-email list']);
      } else if (existing.has(email) || add.has(email)) {
        s.duplicates++;
        s.report.push([email, 'Skipped', 'Already on the list']);
        if (tags.length) tagsForExisting.push({ email, tags });
      } else {
        add.set(email, { first: (row[m.first] ?? '').trim().slice(0, 100), last: (row[m.last] ?? '').trim().slice(0, 100), tags });
        s.imported++;
        s.report.push([email, 'Imported', '']);
      }
    }
  }
  const emails = [...add.keys()];
  for (let i = 0; i < emails.length; i += 1000) {
    const chunk = emails.slice(i, i + 1000);
    await q(
      `INSERT INTO subscribers (email, first_name, last_name, source)
       SELECT e, f, l, 'Import' FROM unnest($1::text[], $2::text[], $3::text[]) AS t(e, f, l)
       ON CONFLICT (email) DO UPDATE SET deleted_at = NULL, status = 'subscribed', first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, updated_at = now()`,
      [chunk, chunk.map((e) => add.get(e)!.first), chunk.map((e) => add.get(e)!.last)],
    );
  }
  // Tags become groups.
  const pairs: [string, string][] = [];
  for (const [email, v] of add) for (const t of v.tags) pairs.push([email, t]);
  for (const x of tagsForExisting) for (const t of x.tags) pairs.push([x.email, t]);
  if (pairs.length) {
    const names = [...new Set(pairs.map((p) => p[1]))];
    await q(`INSERT INTO groups (name) SELECT unnest($1::text[]) ON CONFLICT (name) DO NOTHING`, [names]);
    await q(
      `INSERT INTO subscriber_groups (subscriber_id, group_id)
       SELECT s.id, g.id FROM unnest($1::text[], $2::text[]) AS t(e, n) JOIN subscribers s ON s.email = t.e JOIN groups g ON g.name = t.n
       ON CONFLICT DO NOTHING`,
      [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
    );
  }
  await audit(who, 'Imported mailing list', `${s.imported} imported, ${s.duplicates} duplicates, ${s.suppressed} suppressed, ${s.invalid} invalid`);
  await markDirty();
  return s;
}

export const reportCsv = (s: ImportSummary) => toCsv(['Email', 'Result', 'Detail'], s.report);

// ---- the list ---------------------------------------------------------------------------------------

export interface Subscriber {
  id: number;
  email: string;
  first_name: string;
  last_name: string;
  status: Status;
  source: string;
  created_at: string;
  groups: string[];
}

export async function list(opts: { search?: string; status?: string; group?: number; offset?: number }) {
  const where = ['s.deleted_at IS NULL'];
  const params: unknown[] = [];
  if (opts.search) {
    params.push(`%${opts.search.toLowerCase()}%`);
    where.push(`(s.email LIKE $${params.length} OR lower(s.first_name || ' ' || s.last_name) LIKE $${params.length})`);
  }
  if (opts.status && ['subscribed', 'unsubscribed', 'bounced'].includes(opts.status)) {
    params.push(opts.status);
    where.push(`s.status = $${params.length}`);
  }
  if (opts.group) {
    params.push(opts.group);
    where.push(`EXISTS (SELECT 1 FROM subscriber_groups sg WHERE sg.subscriber_id = s.id AND sg.group_id = $${params.length})`);
  }
  const w = where.join(' AND ');
  const total = Number((await one<{ n: string }>(`SELECT count(*)::text n FROM subscribers s WHERE ${w}`, params))?.n ?? 0);
  params.push(Math.max(0, opts.offset ?? 0));
  const rows = await q<Subscriber>(
    `SELECT s.id, s.email, s.first_name, s.last_name, s.status, s.source, s.created_at,
       COALESCE((SELECT array_agg(g.name ORDER BY g.name) FROM subscriber_groups sg JOIN groups g ON g.id = sg.group_id WHERE sg.subscriber_id = s.id), '{}') AS groups
     FROM subscribers s WHERE ${w} ORDER BY s.created_at DESC, s.id DESC LIMIT 100 OFFSET $${params.length}`,
    params,
  );
  return { total, rows };
}

export async function counts() {
  const r = await one<{ subscribed: string; unsubscribed: string; bounced: string; suppressed: string }>(
    `SELECT
       count(*) FILTER (WHERE status = 'subscribed')::text AS subscribed,
       count(*) FILTER (WHERE status = 'unsubscribed')::text AS unsubscribed,
       count(*) FILTER (WHERE status = 'bounced')::text AS bounced,
       (SELECT count(*) FROM suppression)::text AS suppressed
     FROM subscribers WHERE deleted_at IS NULL`,
  );
  return { subscribed: Number(r?.subscribed ?? 0), unsubscribed: Number(r?.unsubscribed ?? 0), bounced: Number(r?.bounced ?? 0), suppressed: Number(r?.suppressed ?? 0) };
}

export async function addOne(who: string, d: { email: string; first_name?: string; last_name?: string; groups?: number[] }, force = false) {
  const email = norm(d.email);
  if (!EMAIL_RE.test(email)) throw new UserError('That does not look like an email address.');
  const supp = await one<{ reason: string }>('SELECT reason FROM suppression WHERE email = $1', [email]);
  if (supp && !force)
    throw new UserError(`This address is on the do-not-email list (${supp.reason}). Only add it back if the person asked you to.`, 409);
  if (supp) await q('DELETE FROM suppression WHERE email = $1', [email]);
  const ex = await one<{ id: number; deleted_at: string | null }>('SELECT id, deleted_at FROM subscribers WHERE email = $1', [email]);
  if (ex && !ex.deleted_at) throw new UserError('This address is already on the list.', 409);
  const r = await one<{ id: number }>(
    `INSERT INTO subscribers (email, first_name, last_name, source) VALUES ($1, $2, $3, 'Added by hand')
     ON CONFLICT (email) DO UPDATE SET deleted_at = NULL, status = 'subscribed', first_name = EXCLUDED.first_name, last_name = EXCLUDED.last_name, updated_at = now()
     RETURNING id`,
    [email, (d.first_name ?? '').trim(), (d.last_name ?? '').trim()],
  );
  await setGroups(r!.id, d.groups ?? []);
  await audit(who, 'Added subscriber', email);
  await markDirty();
  return r!.id;
}

export async function update(who: string, id: number, d: { first_name?: string; last_name?: string; status?: Status; groups?: number[] }) {
  const cur = await one<{ email: string; status: Status }>('SELECT email, status FROM subscribers WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!cur) throw new UserError('Not found.', 404);
  if (d.status === 'subscribed' && cur.status !== 'subscribed') {
    const supp = await one('SELECT 1 FROM suppression WHERE email = $1', [cur.email]);
    if (supp) await q('DELETE FROM suppression WHERE email = $1', [cur.email]);
  }
  if (d.status && d.status !== 'subscribed' && cur.status === 'subscribed')
    await q(`INSERT INTO suppression (email, reason) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING`, [cur.email, 'Unsubscribed by the gallery']);
  await q(
    `UPDATE subscribers SET first_name = COALESCE($2, first_name), last_name = COALESCE($3, last_name), status = COALESCE($4, status), updated_at = now() WHERE id = $1`,
    [id, d.first_name?.trim() ?? null, d.last_name?.trim() ?? null, d.status ?? null],
  );
  if (d.groups) await setGroups(id, d.groups);
  await audit(who, 'Edited subscriber', `${cur.email}${d.status && d.status !== cur.status ? ` (${cur.status} -> ${d.status})` : ''}`);
  await markDirty();
}

async function setGroups(id: number, groups: number[]) {
  await q('DELETE FROM subscriber_groups WHERE subscriber_id = $1', [id]);
  if (groups.length)
    await q('INSERT INTO subscriber_groups (subscriber_id, group_id) SELECT $1, unnest($2::int[]) ON CONFLICT DO NOTHING', [id, groups]);
}

/** Removal is soft for 30 days, so it can be undone. */
export async function remove(who: string, ids: number[], undo = false) {
  await q(`UPDATE subscribers SET deleted_at = ${undo ? 'NULL' : 'now()'}, updated_at = now() WHERE id = ANY($1::int[])`, [ids]);
  await audit(who, undo ? 'Restored subscribers' : 'Deleted subscribers', `${ids.length}`);
  await markDirty();
}

export const listGroups = () =>
  q<{ id: number; name: string; count: number }>(
    `SELECT g.id, g.name, (SELECT count(*) FROM subscriber_groups sg JOIN subscribers s ON s.id = sg.subscriber_id
       WHERE sg.group_id = g.id AND s.deleted_at IS NULL AND s.status = 'subscribed')::int AS count
     FROM groups g ORDER BY g.name`,
  );

export async function addGroup(who: string, name: string) {
  name = name.trim();
  if (!name) throw new UserError('Give the group a name.');
  await q('INSERT INTO groups (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name.slice(0, 60)]);
  await audit(who, 'Created group', name);
}
export async function renameGroup(who: string, id: number, name: string) {
  if (!name.trim()) throw new UserError('Give the group a name.');
  await q('UPDATE groups SET name = $2 WHERE id = $1', [id, name.trim().slice(0, 60)]);
  await audit(who, 'Renamed group', name);
}
/** Returns the members so the removal can be undone. */
export async function deleteGroup(who: string, id: number) {
  const g = await one<{ name: string }>('SELECT name FROM groups WHERE id = $1', [id]);
  const members = (await q<{ subscriber_id: number }>('SELECT subscriber_id FROM subscriber_groups WHERE group_id = $1', [id])).map((r) => r.subscriber_id);
  await q('DELETE FROM groups WHERE id = $1', [id]);
  await audit(who, 'Deleted group', g?.name ?? String(id));
  return { name: g?.name ?? '', members };
}
export async function restoreGroup(who: string, name: string, members: number[]) {
  const r = await one<{ id: number }>('INSERT INTO groups (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id', [name]);
  if (members.length) await q('INSERT INTO subscriber_groups (subscriber_id, group_id) SELECT unnest($1::int[]), $2 ON CONFLICT DO NOTHING', [members, r!.id]);
  await audit(who, 'Restored group', name);
}

/** Every subscriber, plus the do-not-email list, as CSV (opens in Excel, Numbers, Google Sheets). */
export async function exportCsv() {
  const rows = await q<Subscriber>(
    `SELECT s.email, s.first_name, s.last_name, s.status, s.source, s.created_at,
       COALESCE((SELECT array_agg(g.name ORDER BY g.name) FROM subscriber_groups sg JOIN groups g ON g.id = sg.group_id WHERE sg.subscriber_id = s.id), '{}') AS groups
     FROM subscribers s WHERE s.deleted_at IS NULL ORDER BY s.email`,
  );
  const supp = await q<{ email: string; reason: string; created_at: string }>(
    `SELECT email, reason, created_at FROM suppression WHERE email NOT IN (SELECT email FROM subscribers WHERE deleted_at IS NULL) ORDER BY email`,
  );
  return toCsv(
    ['Email Address', 'First Name', 'Last Name', 'Status', 'Groups', 'Source', 'Added'],
    [
      ...rows.map((r) => [r.email, r.first_name, r.last_name, r.status, r.groups.join(', '), r.source, new Date(r.created_at).toISOString().slice(0, 10)]),
      ...supp.map((r) => [r.email, '', '', 'do not email', '', r.reason, new Date(r.created_at).toISOString().slice(0, 10)]),
    ],
  );
}

/** Recipients for a newsletter: subscribed, not suppressed, in any of the groups (or everyone). */
export async function recipients(audience: { all: boolean; groups: number[] }) {
  const groupFilter = audience.all ? '' : 'AND EXISTS (SELECT 1 FROM subscriber_groups sg WHERE sg.subscriber_id = s.id AND sg.group_id = ANY($1::int[]))';
  return q<{ email: string; first_name: string; last_name: string }>(
    `SELECT s.email, s.first_name, s.last_name FROM subscribers s
     WHERE s.deleted_at IS NULL AND s.status = 'subscribed' AND NOT EXISTS (SELECT 1 FROM suppression x WHERE x.email = s.email) ${groupFilter}
     ORDER BY s.email`,
    audience.all ? [] : [audience.groups],
  );
}

/** From the site's newsletter form (src/pages/api/forms.ts). Someone who signs up on the website has
 *  asked to receive the newsletter, so this is the one place a suppressed address is taken off the
 *  do-not-email list automatically. */
export async function fromSignupForm(email: string, inResend: boolean) {
  email = norm(email);
  if (!EMAIL_RE.test(email)) return;
  await q('DELETE FROM suppression WHERE email = $1', [email]);
  await q(
    `INSERT INTO subscribers (email, source, resend_state) VALUES ($1, 'Website signup', $2)
     ON CONFLICT (email) DO UPDATE SET status = 'subscribed', deleted_at = NULL, updated_at = now()`,
    [email, inResend ? 'subscribed' : null],
  );
  await markDirty();
}
