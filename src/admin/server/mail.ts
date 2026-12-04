// Single emails from the panel (login links, test newsletters, inquiry replies) through Resend.
// Without a key (local development) the email is written to .admin-data/outbox/ instead, so every
// flow can still be followed end to end.
import { Resend } from 'resend';
import { env, fromAddress, resendKey } from './env';

let client: Resend | null = null;
export function resend(): Resend | null {
  const key = resendKey();
  if (!key) return null;
  client ??= new Resend(key);
  return client;
}

export interface Mail {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

export async function sendMail(m: Mail): Promise<{ id?: string; error?: string }> {
  const r = resend();
  if (!r) {
    if (process.env.VERCEL) return { error: 'Email is not configured (ADMIN_RESEND_API_KEY).' };
    const fs = await import('node:fs');
    fs.mkdirSync('.admin-data/outbox', { recursive: true });
    const file = `.admin-data/outbox/${Date.now()}-${m.to.replace(/[^\w.@-]/g, '_')}.html`;
    fs.writeFileSync(file, `<!-- To: ${m.to}\nSubject: ${m.subject}\nReply-To: ${m.replyTo ?? ''} -->\n${m.html}`);
    console.log(`[admin mail] (no RESEND key) "${m.subject}" to ${m.to} -> ${file}`);
    return { id: 'local' };
  }
  const { data, error } = await r.emails.send({
    from: fromAddress(),
    to: m.to,
    subject: m.subject,
    html: m.html,
    text: m.text,
    replyTo: m.replyTo,
    headers: m.headers,
  });
  if (error) return { error: error.message };
  return { id: data?.id };
}

export const webhookSecret = () => env('RESEND_WEBHOOK_SECRET');
