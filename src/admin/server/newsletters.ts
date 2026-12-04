// Newsletters: block editor content, starter templates, the branded email, and sending through Resend
// Broadcasts. A send runs in steps (copy the list to Resend, build the recipient segment, create the
// broadcast); the panel advances it while it is open and the daily job finishes anything left over.
import { esc } from '../../lib/email';
import { ADDRESS_LINE } from './galleryInfo';
import { audit, one, q } from './db';
import { fromAddress, galleryInbox, siteUrl } from './env';
import { resend, sendMail } from './mail';
import { sanitizeRich } from './sanitize';
import { BORDER, INK, LABEL, ORANGE, P, PAPER, button, frame } from './emailTemplates';
import { allSegment, checkPush, createSendSegment, importStatus, reconcile, startPush } from './resendSync';
import { recipients } from './subscribers';
import { UserError } from './content';

export type Block =
  | { type: 'heading'; text: string }
  | { type: 'text'; html: string }
  | { type: 'image'; src: string; alt: string; link?: string }
  | { type: 'button'; text: string; url: string }
  | { type: 'event'; title: string; dates: string; text: string; src: string; alt: string; url: string }
  | { type: 'divider' };

export interface Audience {
  all: boolean;
  groups: number[];
}

export interface Newsletter {
  id: number;
  subject: string;
  preview: string;
  blocks: Block[];
  audience: Audience;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';
  scheduled_at: string | null;
  sent_at: string | null;
  recipients: number | null;
  broadcast_id: string | null;
  segment_id: string | null;
  progress: { step: string; importId?: string; scheduledAt?: string | null; started?: boolean } | null;
  stats: Record<string, number> | null;
  error: string | null;
  updated_at: string;
  created_at: string;
  created_by: string;
}

// ---- starter templates ------------------------------------------------------------------------------

export const TEMPLATES: { id: string; name: string; description: string; subject: string; preview: string; blocks: Block[] }[] = [
  {
    id: 'opening',
    name: 'Exhibition opening',
    description: 'Invite people to the opening of a new show.',
    subject: 'Opening: [show title], [day and date]',
    preview: 'Join us for the opening reception at 46 Chambers Street.',
    blocks: [
      { type: 'heading', text: 'You are invited to the opening' },
      { type: 'text', html: '<p>Join us on <strong>[day, date], [time]</strong> for the opening of <em>[show title]</em>, with [artists].</p>' },
      { type: 'divider' },
      { type: 'text', html: '<p>The show is on view Saturdays and Sundays, 1–5 pm, and by appointment, through [closing date].</p>' },
      { type: 'button', text: 'See the show', url: '/exhibitions' },
    ],
  },
  {
    id: 'event',
    name: 'Event or concert invite',
    description: 'A music night, film or talk.',
    subject: '[Event title] at Holland Tunnel, [date]',
    preview: 'Live music at the gallery. Suggested donation $10.',
    blocks: [
      { type: 'heading', text: '[Event title]' },
      { type: 'text', html: '<p><strong>[Day, date], [time]</strong><br>46 Chambers Street, Newburgh</p><p>[Who is playing and what to expect.]</p><p>Suggested donation $10.</p>' },
      { type: 'button', text: 'More about the evening', url: '/events' },
    ],
  },
  {
    id: 'news',
    name: 'General news',
    description: 'A letter from the gallery.',
    subject: 'News from Holland Tunnel',
    preview: 'What is on at the gallery this month.',
    blocks: [
      { type: 'heading', text: 'News from Holland Tunnel' },
      { type: 'text', html: '<p>Dear friends,</p><p>[Your news.]</p><p>Paulien</p>' },
    ],
  },
];

// ---- cleaning what the editor sends --------------------------------------------------------------------

const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const url = (v: unknown) => {
  const s = str(v, 1000);
  if (!s) return '';
  if (/^(https?:\/\/|mailto:|tel:)/i.test(s)) return s;
  if (s.startsWith('/')) return s;
  return /^[\w.-]+\.[a-z]{2,}/i.test(s) ? `https://${s}` : '';
};

export function cleanBlocks(input: unknown): Block[] {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 60).flatMap((b: any): Block[] => {
    switch (b?.type) {
      case 'heading': return [{ type: 'heading', text: str(b.text, 200) }];
      case 'text': return [{ type: 'text', html: sanitizeRich(str(b.html, 20000)) }];
      case 'image': return [{ type: 'image', src: str(b.src, 300), alt: str(b.alt, 300), link: url(b.link) }];
      case 'button': return [{ type: 'button', text: str(b.text, 80), url: url(b.url) }];
      case 'event': return [{ type: 'event', title: str(b.title, 200), dates: str(b.dates, 200), text: str(b.text, 1000), src: str(b.src, 300), alt: str(b.alt, 300), url: url(b.url) }];
      case 'divider': return [{ type: 'divider' }];
      default: return [];
    }
  });
}

// ---- the email ----------------------------------------------------------------------------------------

/** Public address of a picture for emails (pictures must load from the web, not the panel). */
export const mediaUrl = (src: string, width = 1200) => {
  if (!src) return '';
  if (/^https?:\/\//.test(src)) return src;
  const path = src.startsWith('/') ? `public${src}` : `src/assets/${src}`;
  return `${siteUrl()}/api/media?p=${encodeURIComponent(path)}&w=${width}`;
};
const abs = (u: string) => (u.startsWith('/') ? siteUrl() + u : u);

/** Email-safe version of the editor's rich text: inline styles on every element. */
function richToEmail(html: string) {
  return html
    .replace(/<p>/g, `<p style="margin:0 0 14px;${P(16, 25, `color:${INK};`)}">`)
    .replace(/<h2>/g, `<h2 style="margin:22px 0 10px;${P(22, 28, `font-weight:700;color:${INK};`)}">`)
    .replace(/<h3>/g, `<h3 style="margin:18px 0 8px;${P(18, 24, `font-weight:700;color:${INK};`)}">`)
    .replace(/<ul>/g, `<ul style="margin:0 0 14px;padding-left:22px;${P(16, 25, `color:${INK};`)}">`)
    .replace(/<ol>/g, `<ol style="margin:0 0 14px;padding-left:22px;${P(16, 25, `color:${INK};`)}">`)
    .replace(/<li>/g, '<li style="margin:0 0 6px;">')
    .replace(/<a href="([^"]*)">/g, (_, h) => `<a href="${abs(h.replace(/&amp;/g, '&')).replace(/"/g, '&quot;')}" style="color:${INK};text-decoration:underline;">`);
}

function blockHtml(b: Block): string {
  switch (b.type) {
    case 'heading':
      return `<h1 style="margin:0 0 14px;${P(26, 32, `font-weight:700;color:${INK};`)}">${esc(b.text)}</h1>`;
    case 'text':
      return richToEmail(b.html);
    case 'divider':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 24px;"><tr>
        <td width="44" style="width:44px;"><div style="height:3px;line-height:3px;font-size:0;background-color:${ORANGE};">&nbsp;</div></td><td></td></tr></table>`;
    case 'button':
      return b.url ? `${button(abs(b.url), b.text || 'Read more')}<div style="height:18px;line-height:18px;font-size:0;">&nbsp;</div>` : '';
    case 'image': {
      if (!b.src) return '';
      const img = `<img src="${esc(mediaUrl(b.src))}" width="544" alt="${esc(b.alt)}" style="display:block;width:100%;max-width:544px;height:auto;border:0;${P(14, 20, `color:${LABEL};`)}">`;
      return `<div style="margin:6px 0 20px;">${b.link ? `<a href="${esc(abs(b.link))}">${img}</a>` : img}</div>`;
    }
    case 'event':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px;border:1px solid ${BORDER};border-top:4px solid ${INK};"><tr><td>
        ${b.src ? `<a href="${esc(abs(b.url))}"><img src="${esc(mediaUrl(b.src))}" width="542" alt="${esc(b.alt)}" style="display:block;width:100%;max-width:542px;height:auto;border:0;"></a>` : ''}
        <div style="padding:18px 20px 20px;">
          <p style="margin:0 0 6px;${P(12, 16, `font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${ORANGE};`)}">${esc(b.dates)}</p>
          <p style="margin:0 0 8px;${P(22, 28, `font-weight:700;color:${INK};`)}"><a href="${esc(abs(b.url))}" style="color:${INK};text-decoration:none;">${esc(b.title)}</a></p>
          ${b.text ? `<p style="margin:0 0 4px;${P(15, 23, `color:${INK};`)}">${esc(b.text)}</p>` : ''}
          ${b.url ? `<p style="margin:12px 0 0;${P(14, 20, 'font-weight:700;')}"><a href="${esc(abs(b.url))}" style="color:${INK};text-decoration:underline;">More information</a></p>` : ''}
        </div></td></tr></table>`;
  }
}

/** The full email. `unsubscribe` is Resend's per-person link placeholder, or a stand-in for tests. */
export function renderNewsletter(n: Pick<Newsletter, 'subject' | 'preview' | 'blocks'>, unsubscribe = '{{{RESEND_UNSUBSCRIBE_URL}}}') {
  const origin = siteUrl();
  const card = n.blocks.map(blockHtml).join('\n');
  const html = frame({
    origin,
    title: n.subject,
    preview: n.preview || n.subject,
    card,
    footer: `
      You are receiving this because you signed up for news from Holland Tunnel Gallery.<br>
      <a href="${unsubscribe}" style="color:${LABEL};text-decoration:underline;">Unsubscribe</a> ·
      <a href="${origin}/" style="color:${LABEL};text-decoration:underline;">hollandtunnelgallery.com</a><br>
      Holland Tunnel Gallery · ${esc(ADDRESS_LINE())}`,
  });
  const text = [
    ...n.blocks.map((b) => {
      switch (b.type) {
        case 'heading': return b.text.toUpperCase();
        case 'text': return b.html.replace(/<li>/g, '- ').replace(/<br>/g, '\n').replace(/<\/(p|h2|h3|li|ul|ol)>/g, '\n').replace(/<a href="([^"]*)">([^<]*)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
        case 'button': return b.url ? `${b.text}: ${abs(b.url)}` : '';
        case 'event': return `${b.title}\n${b.dates}\n${b.text}\n${abs(b.url)}`.trim();
        case 'image': return b.alt ? `[${b.alt}]` : '';
        case 'divider': return '---';
      }
    }),
    '',
    `Unsubscribe: ${unsubscribe}`,
    `Holland Tunnel Gallery · ${ADDRESS_LINE()}`,
  ].filter((x) => x !== undefined).join('\n\n');
  return { html: html.replace(/\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/g, unsubscribe), text };
}

// ---- storage ------------------------------------------------------------------------------------------

export const listNewsletters = () =>
  q<Newsletter>(`SELECT * FROM newsletters WHERE deleted_at IS NULL ORDER BY COALESCE(sent_at, scheduled_at, updated_at) DESC`);

export async function getNewsletter(id: number) {
  const n = await one<Newsletter>('SELECT * FROM newsletters WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!n) throw new UserError('Newsletter not found.', 404);
  return n;
}

export async function createNewsletter(who: string, templateId?: string, copyOf?: number) {
  let subject = '', preview = '', blocks: Block[] = [], audience: Audience = { all: true, groups: [] };
  if (copyOf) {
    const src = await getNewsletter(copyOf);
    ({ subject, preview, blocks, audience } = src);
    subject = `Copy of ${subject}`;
  } else if (templateId) {
    const t = TEMPLATES.find((x) => x.id === templateId);
    if (t) ({ subject, preview, blocks } = structuredClone(t));
  }
  const r = await one<{ id: number }>(
    `INSERT INTO newsletters (subject, preview, blocks, audience, created_by) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5) RETURNING id`,
    [subject, preview, JSON.stringify(blocks), JSON.stringify(audience), who],
  );
  await audit(who, copyOf ? 'Duplicated newsletter' : 'Started a newsletter', subject);
  return r!.id;
}

export async function saveNewsletter(who: string, id: number, d: { subject?: string; preview?: string; blocks?: unknown; audience?: Audience }) {
  const n = await getNewsletter(id);
  if (n.status !== 'draft' && n.status !== 'failed') throw new UserError('This newsletter has already been sent or scheduled, so it can no longer be changed. Use Duplicate to make a new one from it.', 409);
  const blocks = d.blocks !== undefined ? cleanBlocks(d.blocks) : n.blocks;
  const audience: Audience = d.audience
    ? { all: !!d.audience.all, groups: (d.audience.groups ?? []).map(Number).filter(Number.isInteger) }
    : n.audience;
  const r = await one<{ updated_at: string }>(
    `UPDATE newsletters SET subject = $2, preview = $3, blocks = $4::jsonb, audience = $5::jsonb, updated_at = now(), status = 'draft', error = NULL WHERE id = $1 RETURNING updated_at`,
    [id, str(d.subject ?? n.subject, 200), str(d.preview ?? n.preview, 200), JSON.stringify(blocks), JSON.stringify(audience)],
  );
  const last = await one<{ recent: boolean }>(
    `SELECT created_at > now() - interval '10 minutes' AS recent FROM versions WHERE kind = 'newsletter' AND key = $1 ORDER BY id DESC LIMIT 1`,
    [String(id)],
  );
  if (!last?.recent)
    await q(`INSERT INTO versions (kind, key, data, label, created_by) VALUES ('newsletter', $1, $2::jsonb, 'Draft', $3)`, [
      String(id), JSON.stringify({ subject: d.subject ?? n.subject, preview: d.preview ?? n.preview, blocks, audience }), who,
    ]);
  await q(`DELETE FROM versions WHERE kind = 'newsletter' AND key = $1 AND id NOT IN (SELECT id FROM versions WHERE kind = 'newsletter' AND key = $1 ORDER BY id DESC LIMIT 20)`, [String(id)]);
  return r!.updated_at;
}

export async function deleteNewsletter(who: string, id: number, undo = false) {
  const n = await one<Newsletter>('SELECT * FROM newsletters WHERE id = $1', [id]);
  if (!n) throw new UserError('Not found.', 404);
  if (!undo && (n.status === 'scheduled' || n.status === 'sending')) throw new UserError('Cancel the scheduled send first.');
  await q(`UPDATE newsletters SET deleted_at = ${undo ? 'NULL' : 'now()'} WHERE id = $1`, [id]);
  await audit(who, undo ? 'Restored newsletter' : 'Deleted newsletter', n.subject);
}

export async function countRecipients(a: Audience) {
  return (await recipients(a)).length;
}

export async function sendTest(who: string, id: number, to: string) {
  const n = await getNewsletter(id);
  if (!n.subject.trim()) throw new UserError('Add a subject first.');
  const { html, text } = renderNewsletter(n, `${siteUrl()}/#newsletter`);
  const r = await sendMail({
    to,
    subject: `[Test] ${n.subject}`,
    html: html.replace('<body style="margin:0;padding:0;', `<body style="margin:0;padding:0;`),
    text: `This is a test. The Unsubscribe link only works in the real newsletter.\n\n${text}`,
    replyTo: galleryInbox(),
  });
  if (r.error) throw new UserError(`The test did not send: ${r.error}`, 502);
  await audit(who, 'Sent a test newsletter', `${n.subject} to ${to}`);
}

// ---- sending ------------------------------------------------------------------------------------------

/** "2026-12-10T10:00" in New York -> ISO with the right offset (EST or EDT on that day). */
export function easternToIso(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) throw new UserError('Choose a date and time.');
  const guess = new Date(`${local}:00Z`);
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })
    .formatToParts(guess).find((p) => p.type === 'timeZoneName')!.value; // "GMT-5"
  const h = Number(tz.replace('GMT', '')) || 0;
  return new Date(guess.getTime() - h * 3600_000).toISOString();
}

export async function startSend(who: string, id: number, scheduleLocal: string | null) {
  const n = await getNewsletter(id);
  if (n.status !== 'draft' && n.status !== 'failed') throw new UserError('This newsletter has already been sent or scheduled.');
  if (!n.subject.trim()) throw new UserError('Add a subject.');
  if (!n.blocks.length) throw new UserError('The newsletter is empty.');
  if (!resend()) throw new UserError('Sending is not set up yet (ADMIN_RESEND_API_KEY). Ask your developer.', 503);
  if (!n.audience.all && !n.audience.groups.length) throw new UserError('Choose who it goes to.');
  const scheduledAt = scheduleLocal ? easternToIso(scheduleLocal) : null;
  if (scheduledAt && Date.parse(scheduledAt) < Date.now() + 5 * 60_000) throw new UserError('Choose a time at least 5 minutes from now.');
  if (scheduledAt && Date.parse(scheduledAt) > Date.now() + 60 * 86400_000) throw new UserError('Choose a time within the next two months.');
  if (!n.audience.all) {
    const other = await one<{ subject: string }>(`SELECT subject FROM newsletters WHERE id <> $1 AND status IN ('scheduled','sending') AND (audience->>'all')::boolean = false AND deleted_at IS NULL`, [id]);
    if (other) throw new UserError(`"${other.subject}" is already waiting to go to some groups. Only one group newsletter can wait at a time: send that one first, or send this one to everyone.`, 409);
  }
  const count = await countRecipients(n.audience);
  if (!count) throw new UserError('Nobody would receive this: the chosen groups have no subscribers.');
  await q(
    `UPDATE newsletters SET status = 'sending', recipients = $2, scheduled_at = $3, progress = $4::jsonb, error = NULL WHERE id = $1`,
    [id, count, scheduledAt, JSON.stringify({ step: 'sync', scheduledAt })],
  );
  await audit(who, scheduledAt ? 'Scheduled newsletter' : 'Sent newsletter', `${n.subject} to ${count} people${scheduledAt ? ` at ${scheduledAt}` : ''}`);
  return advanceSend(id);
}

/** Moves a send one step forward. Safe to call repeatedly. */
export async function advanceSend(id: number): Promise<{ status: Newsletter['status']; step: string; error?: string }> {
  const n = await getNewsletter(id);
  if (n.status !== 'sending' || !n.progress) return { status: n.status, step: n.progress?.step ?? 'done' };
  const p = { ...n.progress };
  const save = () => q('UPDATE newsletters SET progress = $2::jsonb WHERE id = $1', [id, JSON.stringify(p)]);
  const fail = async (msg: string) => {
    await q(`UPDATE newsletters SET status = 'failed', error = $2 WHERE id = $1`, [id, msg]);
    return { status: 'failed' as const, step: p.step, error: msg };
  };
  try {
    if (p.step === 'sync') {
      if (!p.started) {
        await reconcile();
        const s = await startPush();
        p.started = true;
        if (s === 'done') p.step = 'segment', (p.started = false);
        await save();
        if (p.step === 'sync') return { status: 'sending', step: 'sync' };
      } else {
        const s = await checkPush();
        if (s === 'running') return { status: 'sending', step: 'sync' };
        if (typeof s === 'object') return fail(`Copying the list to Resend failed: ${s.failed}`);
        p.step = 'segment';
        p.started = false;
        await save();
      }
    }
    if (p.step === 'segment') {
      if (n.audience.all) {
        const seg = await allSegment();
        await q('UPDATE newsletters SET segment_id = NULL WHERE id = $1', [id]);
        p.step = 'broadcast';
        (p as any).segmentId = seg;
        await save();
      } else if (!p.importId) {
        const emails = (await recipients(n.audience)).map((r) => r.email);
        const { segmentId, importId } = await createSendSegment(id, emails);
        await q('UPDATE newsletters SET segment_id = $2 WHERE id = $1', [id, segmentId]);
        p.importId = importId;
        (p as any).segmentId = segmentId;
        await save();
        return { status: 'sending', step: 'segment' };
      } else {
        const s = await importStatus(p.importId);
        if (s === 'running') return { status: 'sending', step: 'segment' };
        if (s === 'failed') return fail('Resend could not prepare the recipients.');
        p.step = 'broadcast';
        await save();
      }
    }
    if (p.step === 'broadcast') {
      const r = resend()!;
      const { html, text } = renderNewsletter(n);
      const { data, error } = await r.broadcasts.create({
        name: `${n.subject} (${new Date().toISOString().slice(0, 10)})`,
        segmentId: (p as any).segmentId,
        from: fromAddress(),
        replyTo: galleryInbox(),
        subject: n.subject,
        previewText: n.preview || undefined,
        html,
        text,
        send: true,
        ...(p.scheduledAt ? { scheduledAt: p.scheduledAt } : {}),
      } as any);
      if (error || !data) return fail(`Resend did not accept the newsletter: ${error?.message}`);
      await q(
        `UPDATE newsletters SET status = $2, broadcast_id = $3, sent_at = $4, progress = NULL WHERE id = $1`,
        [id, p.scheduledAt ? 'scheduled' : 'sent', data.id, p.scheduledAt ?? new Date().toISOString()],
      );
      return { status: p.scheduledAt ? 'scheduled' : 'sent', step: 'done' };
    }
  } catch (e) {
    return fail((e as Error).message);
  }
  return { status: 'sending', step: p.step };
}

export async function cancelScheduled(who: string, id: number) {
  const n = await getNewsletter(id);
  if (n.status !== 'scheduled' || !n.broadcast_id) throw new UserError('This newsletter is not scheduled.');
  const { error } = await resend()!.broadcasts.cancel(n.broadcast_id);
  if (error) throw new UserError(`Could not cancel: ${error.message}`, 502);
  await q(`UPDATE newsletters SET status = 'draft', broadcast_id = NULL, scheduled_at = NULL, sent_at = NULL WHERE id = $1`, [id]);
  await audit(who, 'Cancelled scheduled newsletter', n.subject);
}

/** Scheduled newsletters whose time has passed are sent now. */
export async function settleScheduled() {
  await q(`UPDATE newsletters SET status = 'sent' WHERE status = 'scheduled' AND scheduled_at < now()`);
}

/** Delivered / opened / clicked / bounced / unsubscribed counts. Asks Resend first (exact), falls
 *  back to the webhook events the panel recorded. Cached for 10 minutes. */
export async function stats(id: number) {
  const n = await getNewsletter(id);
  if (!n.broadcast_id) return null;
  const cached = n.stats as (Record<string, number> & { at?: number }) | null;
  if (cached?.at && Date.now() - cached.at < 10 * 60_000) return cached;
  const out: Record<string, number> = { delivered: 0, opened: 0, clicked: 0, bounced: 0, unsubscribed: 0 };
  const r = resend();
  let fromApi = false;
  if (r && n.status === 'sent') {
    try {
      for (const type of Object.keys(out) as ('delivered' | 'opened' | 'clicked' | 'bounced' | 'unsubscribed')[]) {
        let after: string | undefined;
        let total = 0;
        for (let page = 0; page < 60; page++) {
          const { data, error } = await r.broadcasts.recipients(n.broadcast_id, { type, limit: 100, ...(after ? { after } : {}) } as any);
          if (error || !data) throw new Error(error?.message);
          total += data.data.length;
          if (!data.has_more || !data.data.length) break;
          after = data.data[data.data.length - 1].id;
          await new Promise((res) => setTimeout(res, 550)); // Resend allows about 2 requests a second
        }
        out[type] = total;
      }
      fromApi = true;
    } catch {
      fromApi = false;
    }
  }
  if (!fromApi) {
    const rows = await q<{ type: string; n: string }>(`SELECT type, count(*)::text n FROM newsletter_events WHERE broadcast_id = $1 GROUP BY type`, [n.broadcast_id]);
    for (const row of rows) if (row.type in out) out[row.type] = Number(row.n);
  }
  const saved = { ...out, at: Date.now(), source: fromApi ? 1 : 0 };
  await q('UPDATE newsletters SET stats = $2::jsonb WHERE id = $1', [id, JSON.stringify(saved)]);
  return saved;
}

export const newsletterStyles = { INK, ORANGE, PAPER };
