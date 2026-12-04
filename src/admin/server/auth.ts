// Login by email link. Only invited addresses (the users table) can sign in. Sessions last 30 days.
// Tokens and session ids are random; only their SHA-256 hashes are stored.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env';
import type { AstroCookies } from 'astro';
import { audit, one, q } from './db';
import { sendMail } from './mail';
import { simpleEmail } from './emailTemplates';

export type Role = 'owner' | 'editor';
export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export const COOKIE = 'htg_admin';
const SESSION_DAYS = 30;
const LINK_MINUTES = 20;

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const token = () => randomBytes(32).toString('base64url');
export const normEmail = (e: string) => e.trim().toLowerCase();

/** At most `max` events per `minutes` for this key. Records the attempt. */
export async function rateLimited(key: string, max: number, minutes: number) {
  await q(`DELETE FROM rate_limits WHERE at < now() - interval '1 day'`);
  const r = await one<{ n: string }>(
    `SELECT count(*)::text AS n FROM rate_limits WHERE key = $1 AND at > now() - ($2 || ' minutes')::interval`,
    [key, String(minutes)],
  );
  if (Number(r?.n ?? 0) >= max) return true;
  await q('INSERT INTO rate_limits (key) VALUES ($1)', [key]);
  return false;
}

/** Sends a sign-in link if the address is invited. Always answers the same way, so the form
 *  doesn't reveal who has access. Returns false only when rate-limited. */
export async function requestLink(emailRaw: string, ip: string, origin: string): Promise<'sent' | 'limited'> {
  const email = normEmail(emailRaw);
  if ((await rateLimited(`login-ip:${ip}`, 20, 15)) || (await rateLimited(`login-email:${email}`, 5, 15))) return 'limited';
  const user = await one<User>('SELECT * FROM users WHERE email = $1', [email]);
  if (!user) return 'sent';
  const t = token();
  await q(`INSERT INTO login_tokens (token_hash, email, expires_at) VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`, [
    hash(t), email, String(LINK_MINUTES),
  ]);
  const link = `${origin}/admin/login?token=${t}`;
  await sendMail({
    to: email,
    subject: 'Your sign-in link for the Holland Tunnel website',
    html: simpleEmail({
      origin,
      title: 'Sign in to the website',
      paragraphs: [
        `Press the button to sign in to the Holland Tunnel Gallery admin panel. The link works once, for ${LINK_MINUTES} minutes.`,
        'If you did not ask for this, you can ignore this email.',
      ],
      button: { href: link, text: 'Sign in' },
    }),
    text: `Sign in to the Holland Tunnel Gallery admin panel (link works once, for ${LINK_MINUTES} minutes):\n${link}`,
  });
  return 'sent';
}

/** Exchanges a link token for a session. Returns the new session id, or null if the link is invalid. */
export async function redeemLink(t: string, userAgent: string): Promise<{ sid: string; user: User } | null> {
  const row = await one<{ email: string }>(
    `UPDATE login_tokens SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING email`,
    [hash(t)],
  );
  if (!row) return null;
  const user = await one<User>('SELECT * FROM users WHERE email = $1', [row.email]);
  if (!user) return null;
  const sid = token();
  await q(
    `INSERT INTO sessions (id_hash, user_id, expires_at, user_agent) VALUES ($1, $2, now() + ($3 || ' days')::interval, $4)`,
    [hash(sid), user.id, String(SESSION_DAYS), userAgent.slice(0, 300)],
  );
  await q('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
  await q('DELETE FROM login_tokens WHERE expires_at < now()');
  await audit(user.email, 'Signed in');
  return { sid, user };
}

/** Password sign-in (optional): only when ADMIN_PASSWORD is set, and only for invited users. */
export const passwordEnabled = () => !!env('ADMIN_PASSWORD');
export async function passwordLogin(email: string, password: string, ip: string, userAgent: string): Promise<{ sid: string; user: User } | 'limited' | null> {
  const expected = env('ADMIN_PASSWORD');
  if (!expected) return null;
  if (await rateLimited(`pw-ip:${ip}`, 10, 15)) return 'limited';
  const ok = timingSafeEqual(createHash('sha256').update(password).digest(), createHash('sha256').update(expected).digest());
  const user = await one<User>('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
  if (!ok || !user) {
    await audit(email.trim().toLowerCase() || 'unknown', 'Password sign-in failed', ip);
    return null;
  }
  const sid = token();
  await q(
    `INSERT INTO sessions (id_hash, user_id, expires_at, user_agent) VALUES ($1, $2, now() + ($3 || ' days')::interval, $4)`,
    [hash(sid), user.id, String(SESSION_DAYS), userAgent.slice(0, 300)],
  );
  await q('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
  await audit(user.email, 'Signed in with password');
  return { sid, user };
}

export function setSessionCookie(cookies: AstroCookies, sid: string, secure: boolean) {
  cookies.set(COOKIE, sid, { path: '/', httpOnly: true, secure, sameSite: 'lax', maxAge: SESSION_DAYS * 86400 });
}

/** The signed-in user for this cookie, or null. Removed users lose access at once. */
export async function userFromCookie(cookies: AstroCookies): Promise<User | null> {
  const sid = cookies.get(COOKIE)?.value;
  if (!sid) return null;
  return (
    (await one<User>(
      `SELECT u.id, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id_hash = $1 AND s.expires_at > now()`,
      [hash(sid)],
    )) ?? null
  );
}

export async function signOut(cookies: AstroCookies) {
  const sid = cookies.get(COOKIE)?.value;
  if (sid) await q('DELETE FROM sessions WHERE id_hash = $1', [hash(sid)]);
  cookies.delete(COOKIE, { path: '/' });
}

// ---- users (Owner only) -------------------------------------------------------------------------

export const listUsers = () => q<User & { last_login: string | null }>('SELECT id, email, name, role, last_login FROM users ORDER BY role, email');

export async function inviteUser(by: User, email: string, name: string, role: Role, origin: string) {
  email = normEmail(email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That does not look like an email address.');
  await q(
    `INSERT INTO users (email, name, role) VALUES ($1, $2, $3) ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role`,
    [email, name.trim(), role],
  );
  await audit(by.email, 'Invited user', `${email} (${role})`);
  await sendMail({
    to: email,
    subject: 'You can now edit the Holland Tunnel Gallery website',
    html: simpleEmail({
      origin,
      title: 'You have been invited',
      paragraphs: [
        `${by.name || by.email} invited you to the Holland Tunnel Gallery admin panel.`,
        'There is no password. Go to the sign-in page, type this email address, and we will email you a link to sign in.',
      ],
      button: { href: `${origin}/admin/login`, text: 'Go to sign in' },
    }),
  });
}

export async function removeUser(by: User, id: number) {
  const u = await one<User>('SELECT * FROM users WHERE id = $1', [id]);
  if (!u) return null;
  if (u.id === by.id) throw new Error('You cannot remove yourself.');
  const owners = await one<{ n: string }>(`SELECT count(*)::text n FROM users WHERE role = 'owner'`);
  if (u.role === 'owner' && Number(owners?.n) <= 1) throw new Error('There must always be at least one owner.');
  await q('DELETE FROM users WHERE id = $1', [id]);
  await audit(by.email, 'Removed user', u.email);
  return u;
}
