// Resend tells us about bounces, spam complaints, unsubscribes and newsletter opens/clicks here.
// Set up in Resend: Webhooks -> add https://www.hollandtunnelgallery.com/api/webhooks/resend with the
// events listed in TECHNICAL_HANDOFF.md; put its signing secret in RESEND_WEBHOOK_SECRET.
import type { APIRoute } from 'astro';
import { Resend } from 'resend';
import { one, q } from '../../../admin/server/db';
import { webhookSecret } from '../../../admin/server/mail';
import { unsubscribeInResend } from '../../../admin/server/resendSync';

export const prerender = false;

const suppress = async (email: string, reason: string, status: 'unsubscribed' | 'bounced') => {
  await q(`INSERT INTO suppression (email, reason) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING`, [email, reason]);
  await q(`UPDATE subscribers SET status = $2, updated_at = now() WHERE email = $1 AND status = 'subscribed'`, [email, status]);
};

export const POST: APIRoute = async ({ request }) => {
  const secret = webhookSecret();
  if (!secret) return new Response('Webhook not configured', { status: 503 });
  const payload = await request.text();
  let event: any;
  try {
    const hd = request.headers;
    event = new Resend('re_verify_only').webhooks.verify({
      payload,
      headers: { id: hd.get('svix-id') ?? '', timestamp: hd.get('svix-timestamp') ?? '', signature: hd.get('svix-signature') ?? '' },
      webhookSecret: secret,
    });
  } catch {
    return new Response('Invalid signature', { status: 401 });
  }
  const type: string = event.type;
  const d = event.data ?? {};
  try {
    if (type.startsWith('email.')) {
      const emails: string[] = (d.to ?? []).map((e: string) => e.toLowerCase().replace(/^.*<|>$/g, ''));
      const short = type.slice(6); // delivered, opened, clicked, bounced, complained, …
      if (d.broadcast_id && ['delivered', 'opened', 'clicked', 'bounced', 'complained'].includes(short))
        for (const e of emails)
          await q(`INSERT INTO newsletter_events (broadcast_id, email, type) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [d.broadcast_id, e, short]);
      if (type === 'email.bounced' && /permanent/i.test(d.bounce?.type ?? 'Permanent'))
        for (const e of emails) {
          await suppress(e, 'Bounced (address does not exist)', 'bounced');
          await unsubscribeInResend(e);
        }
      if (type === 'email.complained')
        for (const e of emails) {
          await suppress(e, 'Marked the newsletter as spam', 'unsubscribed');
          await unsubscribeInResend(e);
        }
    } else if (type === 'contact.updated' || type === 'contact.created') {
      const email = String(d.email ?? '').toLowerCase();
      if (!email) return new Response('ok');
      if (d.unsubscribed) {
        await suppress(email, 'Unsubscribed (newsletter link)', 'unsubscribed');
        await q(`UPDATE subscribers SET resend_state = 'unsubscribed' WHERE email = $1`, [email]);
      } else if (type === 'contact.created') {
        // Someone added in Resend directly (or by the site's signup form): make sure the list has them.
        const supp = await one('SELECT 1 FROM suppression WHERE email = $1', [email]);
        if (!supp)
          await q(
            `INSERT INTO subscribers (email, first_name, last_name, source, resend_state) VALUES ($1, $2, $3, 'Resend', 'subscribed')
             ON CONFLICT (email) DO UPDATE SET resend_state = 'subscribed'`,
            [email, d.first_name ?? '', d.last_name ?? ''],
          );
      }
    } else if (type === 'contact.deleted') {
      await q(`UPDATE subscribers SET resend_state = NULL WHERE email = $1`, [String(d.email ?? '').toLowerCase()]);
    } else if (type === 'suppression.added' && d.email) {
      await suppress(String(d.email).toLowerCase(), 'Blocked by Resend (bounce or complaint)', 'bounced');
    }
  } catch (e) {
    console.error('[webhook] failed', type, e);
    return new Response('error', { status: 500 }); // Resend retries
  }
  return new Response('ok');
};
