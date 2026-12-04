// Inquiries: every form submission from the website (contact, rental, school visit, artist profile,
// shop order) is stored here as well as emailed to the gallery, so nothing lives only in the inbox.
import { audit, getSetting, one, q } from './db';
import { esc } from '../../lib/email';
import { galleryInbox, siteUrl } from './env';
import { sendMail } from './mail';
import { toCsv } from './csv';
import { frame, P, INK, LABEL, BORDER, footerAddress } from './emailTemplates';
import { ADDRESS_LINE } from './galleryInfo';
import { UserError } from './content';
import type { User } from './auth';

export const TYPE_LABELS: Record<string, string> = {
  contact: 'Message',
  'rental-inquiry': 'Rental',
  'school-visit': 'School visit',
  'claim-profile': 'Artist profile',
  'shop-order': 'Shop order',
};
export const STATUSES = ['New', 'Replied', 'Booked', 'Closed'] as const;
export type InquiryStatus = (typeof STATUSES)[number];

export interface Inquiry {
  id: number;
  type: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  fields: [string, string][];
  status: InquiryStatus;
  spam: boolean;
  created_at: string;
}

/** Called by the public form handler. Never throws: storing must not stop the email going out. */
export async function storeInquiry(d: { type: string; name: string; email: string; phone: string; subject: string; message: string; fields: [string, string][]; spam?: boolean }) {
  try {
    const r = await one<{ id: number }>(
      `INSERT INTO inquiries (type, name, email, phone, subject, message, fields, spam) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8) RETURNING id`,
      [d.type, d.name.slice(0, 200), d.email.slice(0, 200), d.phone.slice(0, 60), d.subject.slice(0, 300), d.message.slice(0, 20000), JSON.stringify(d.fields), !!d.spam],
    );
    return r?.id ?? null;
  } catch (e) {
    console.error('[inquiries] not stored', e);
    return null;
  }
}

/** Extra addresses that get a copy of every new inquiry (Settings). */
export const notifyAddresses = () => getSetting<string[]>('notify_emails', []);

export async function listInquiries(f: { type?: string; status?: string; spam?: boolean; search?: string; offset?: number }) {
  const where = ['deleted_at IS NULL', `spam = ${f.spam ? 'true' : 'false'}`];
  const params: unknown[] = [];
  if (f.type) { params.push(f.type); where.push(`type = $${params.length}`); }
  if (f.status) { params.push(f.status); where.push(`status = $${params.length}`); }
  if (f.search) { params.push(`%${f.search.toLowerCase()}%`); where.push(`(lower(name) LIKE $${params.length} OR lower(email) LIKE $${params.length} OR lower(message) LIKE $${params.length} OR lower(subject) LIKE $${params.length})`); }
  const w = where.join(' AND ');
  const total = Number((await one<{ n: string }>(`SELECT count(*)::text n FROM inquiries WHERE ${w}`, params))?.n ?? 0);
  params.push(f.offset ?? 0);
  const rows = await q<Inquiry>(`SELECT id, type, name, email, phone, subject, status, spam, created_at, left(message, 160) AS message FROM inquiries WHERE ${w} ORDER BY created_at DESC LIMIT 100 OFFSET $${params.length}`, params);
  return { total, rows };
}

export const newCount = async () => Number((await one<{ n: string }>(`SELECT count(*)::text n FROM inquiries WHERE status = 'New' AND spam = false AND deleted_at IS NULL`))?.n ?? 0);

export async function getInquiry(id: number) {
  const i = await one<Inquiry>('SELECT * FROM inquiries WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!i) throw new UserError('Inquiry not found.', 404);
  const thread = await q<{ id: number; kind: 'reply' | 'note'; body: string; created_at: string; created_by: string }>(
    'SELECT id, kind, body, created_at, created_by FROM inquiry_messages WHERE inquiry_id = $1 ORDER BY created_at',
    [id],
  );
  return { ...i, thread };
}

export async function setStatus(user: User, id: number, status: InquiryStatus) {
  if (!STATUSES.includes(status)) throw new UserError('Unknown status.');
  const prev = await one<{ status: string }>('SELECT status FROM inquiries WHERE id = $1', [id]);
  await q('UPDATE inquiries SET status = $2, updated_at = now() WHERE id = $1', [id, status]);
  await audit(user.email, 'Inquiry status', `#${id} ${prev?.status} -> ${status}`);
  return prev?.status;
}

export async function setSpam(user: User, id: number, spam: boolean) {
  await q('UPDATE inquiries SET spam = $2, updated_at = now() WHERE id = $1', [id, spam]);
  await audit(user.email, spam ? 'Marked inquiry as spam' : 'Not spam', `#${id}`);
}

export async function addNote(user: User, id: number, body: string) {
  if (!body.trim()) throw new UserError('Write a note first.');
  await getInquiry(id);
  await q(`INSERT INTO inquiry_messages (inquiry_id, kind, body, created_by) VALUES ($1, 'note', $2, $3)`, [id, body.trim().slice(0, 10000), user.email]);
}

export async function deleteNote(user: User, inquiryId: number, noteId: number) {
  await q(`DELETE FROM inquiry_messages WHERE id = $1 AND inquiry_id = $2 AND kind = 'note'`, [noteId, inquiryId]);
  await audit(user.email, 'Deleted a note', `inquiry #${inquiryId}`);
}

/** Emails the reply from the gallery's address (replies come back to the gallery inbox) and keeps it. */
export async function reply(user: User, id: number, body: string) {
  const i = await getInquiry(id);
  if (!body.trim()) throw new UserError('Write your reply first.');
  if (!i.email) throw new UserError('This inquiry has no email address to reply to.');
  const origin = siteUrl();
  const subject = `Re: ${i.subject || 'Your message to Holland Tunnel Gallery'}`;
  const sent = new Date(i.created_at).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });
  const paras = body.trim().split(/\n\s*\n/).map((p) => `<p style="margin:0 0 14px;${P(16, 25, `color:${INK};`)}">${esc(p).replace(/\r?\n/g, '<br>')}</p>`).join('');
  const quoted = i.message
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;"><tr><td style="border-left:3px solid ${BORDER};padding:4px 0 4px 14px;${P(14, 21, `color:${LABEL};`)}">
        On ${esc(sent)}, ${esc(i.name || i.email)} wrote:<br>${esc(i.message).replace(/\r?\n/g, '<br>')}</td></tr></table>`
    : '';
  const html = frame({ origin, title: subject, preview: body.slice(0, 140), card: paras + quoted, footer: footerAddress(ADDRESS_LINE()) });
  const text = `${body.trim()}\n\n${i.message ? `On ${sent}, ${i.name || i.email} wrote:\n> ${i.message.replace(/\n/g, '\n> ')}` : ''}`;
  const r = await sendMail({ to: i.email, subject, html, text, replyTo: galleryInbox() });
  if (r.error) throw new UserError(`The reply did not send: ${r.error}`, 502);
  await q(`INSERT INTO inquiry_messages (inquiry_id, kind, body, created_by) VALUES ($1, 'reply', $2, $3)`, [id, body.trim(), user.email]);
  if (i.status === 'New') await q(`UPDATE inquiries SET status = 'Replied', updated_at = now() WHERE id = $1`, [id]);
  await audit(user.email, 'Replied to inquiry', `#${id} ${i.email}`);
}

export async function removeInquiry(user: User, id: number, undo = false) {
  await q(`UPDATE inquiries SET deleted_at = ${undo ? 'NULL' : 'now()'} WHERE id = $1`, [id]);
  await audit(user.email, undo ? 'Restored inquiry' : 'Deleted inquiry', `#${id}`);
}

export async function exportInquiries() {
  const rows = await q<Inquiry & { updated_at: string }>(`SELECT * FROM inquiries WHERE deleted_at IS NULL AND spam = false ORDER BY created_at DESC`);
  return toCsv(
    ['Date', 'Type', 'Status', 'Name', 'Email', 'Phone', 'Subject', 'Message', 'Details'],
    rows.map((r) => [
      new Date(r.created_at).toLocaleString('en-US', { timeZone: 'America/New_York' }),
      TYPE_LABELS[r.type] ?? r.type, r.status, r.name, r.email, r.phone, r.subject, r.message,
      (r.fields ?? []).filter(([k]) => !['Name', 'Email', 'Phone', 'Message'].includes(k)).map(([k, v]) => `${k}: ${v}`).join('; '),
    ]),
  );
}
