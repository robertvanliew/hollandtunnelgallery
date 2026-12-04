// Database for the admin panel: Postgres (Neon's free plan, added from the Vercel Marketplace, which
// sets DATABASE_URL). Without DATABASE_URL (local development only) it falls back to an embedded
// Postgres (PGlite) stored in .admin-data/, so the whole panel can be tried on a laptop.
// Tables are created on first use; every statement is idempotent.

import { env } from "./env";

type Row = Record<string, any>;
interface Driver {
  query(text: string, params?: unknown[]): Promise<Row[]>;
}

let driver: Promise<Driver> | null = null;

async function connect(): Promise<Driver> {
  const url = env("DATABASE_URL");
  if (url) {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(url);
    return { query: async (text, params = []) => (await sql.query(text, params as any[])) as Row[] };
  }
  if (process.env.VERCEL) throw new Error('DATABASE_URL is not set. Add the Neon Postgres integration in Vercel.');
  // Local fallback. The specifier is built at runtime so the production bundle never includes PGlite.
  const mod = '@electric-sql/' + 'pglite';
  const { PGlite } = await import(/* @vite-ignore */ mod);
  const fs = await import('node:fs');
  fs.mkdirSync('.admin-data', { recursive: true });
  const db = new PGlite('.admin-data/pg');
  await db.waitReady;
  return { query: async (text, params = []) => (await db.query(text, params)).rows as Row[] };
}

let migrated: Promise<void> | null = null;

export async function db(): Promise<Driver> {
  driver ??= connect();
  const d = await driver;
  migrated ??= migrate(d).catch((e) => {
    migrated = null;
    throw e;
  });
  await migrated;
  return d;
}

/** Run a query; returns rows. Use $1, $2… placeholders. */
export async function q<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await (await db()).query(text, params)) as T[];
}
export async function one<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(text, params))[0];
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK (role IN ('owner','editor')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_login TIMESTAMPTZ
  )`,
  `CREATE TABLE IF NOT EXISTS login_tokens (
    token_hash TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id_hash TEXT PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    user_agent TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS rate_limits_key ON rate_limits(key, at)`,
  // Website content. One row per editable item (an exhibition, an event, a page file).
  // `live` mirrors what is published in the repository; `draft` is unpublished work (null = no changes).
  `CREATE TABLE IF NOT EXISTS content (
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    live JSONB,
    live_sha TEXT,
    draft JSONB,
    draft_at TIMESTAMPTZ,
    draft_by TEXT,
    published_at TIMESTAMPTZ,
    published_by TEXT,
    PRIMARY KEY (kind, key)
  )`,
  `CREATE TABLE IF NOT EXISTS versions (
    id SERIAL PRIMARY KEY,
    kind TEXT NOT NULL,
    key TEXT NOT NULL,
    data JSONB,
    label TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS versions_item ON versions(kind, key, id DESC)`,
  // Uploaded images and PDFs waiting to be published into the repository.
  `CREATE TABLE IF NOT EXISTS uploads (
    path TEXT PRIMARY KEY,
    mime TEXT NOT NULL,
    data BYTEA NOT NULL,
    width INT,
    height INT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL DEFAULT '',
    published_at TIMESTAMPTZ
  )`,
  `CREATE TABLE IF NOT EXISTS publishes (
    id SERIAL PRIMARY KEY,
    sha TEXT NOT NULL,
    target TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL DEFAULT '',
    live_at TIMESTAMPTZ
  )`,
  // Mailing list
  `CREATE TABLE IF NOT EXISTS subscribers (
    id SERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL DEFAULT '',
    last_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'subscribed' CHECK (status IN ('subscribed','unsubscribed','bounced')),
    source TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    -- What Resend currently holds for this address: null (nothing), 'subscribed' or 'unsubscribed'.
    resend_state TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS groups (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS subscriber_groups (
    subscriber_id INT NOT NULL REFERENCES subscribers(id) ON DELETE CASCADE,
    group_id INT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    PRIMARY KEY (subscriber_id, group_id)
  )`,
  // Addresses that must never be emailed (unsubscribed or cleaned in Mailchimp, complaints, hard bounces).
  `CREATE TABLE IF NOT EXISTS suppression (
    email TEXT PRIMARY KEY,
    reason TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS newsletters (
    id SERIAL PRIMARY KEY,
    subject TEXT NOT NULL DEFAULT '',
    preview TEXT NOT NULL DEFAULT '',
    blocks JSONB NOT NULL DEFAULT '[]',
    audience JSONB NOT NULL DEFAULT '{"all":true,"groups":[]}',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','sending','sent','failed')),
    scheduled_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    recipients INT,
    broadcast_id TEXT,
    segment_id TEXT,
    error TEXT,
    -- Where a send is: {step, importId, ...}; advanced by the panel while open, and by the daily job.
    progress JSONB,
    stats JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL DEFAULT '',
    deleted_at TIMESTAMPTZ
  )`,
  // One row per (newsletter, address, event) from Resend webhooks, for the sent-newsletter counts.
  `CREATE TABLE IF NOT EXISTS newsletter_events (
    broadcast_id TEXT NOT NULL,
    email TEXT NOT NULL,
    type TEXT NOT NULL,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (broadcast_id, email, type)
  )`,
  // Inquiries from the site's forms
  `CREATE TABLE IF NOT EXISTS inquiries (
    id SERIAL PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    fields JSONB NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New','Replied','Booked','Closed')),
    spam BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ
  )`,
  `CREATE TABLE IF NOT EXISTS inquiry_messages (
    id SERIAL PRIMARY KEY,
    inquiry_id INT NOT NULL REFERENCES inquiries(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('reply','note')),
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS audit (
    id SERIAL PRIMARY KEY,
    at TIMESTAMPTZ NOT NULL DEFAULT now(),
    who TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  )`,
];

async function migrate(d: Driver) {
  for (const s of SCHEMA) await d.query(s);
  // First owner: ADMIN_OWNER_EMAIL is invited automatically so the very first login works.
  const owner = env("ADMIN_OWNER_EMAIL")?.trim().toLowerCase();
  if (owner)
    await d.query(`INSERT INTO users (email, name, role) VALUES ($1, '', 'owner') ON CONFLICT (email) DO NOTHING`, [owner]);
}

/** Small key/value settings (notification addresses and the like). */
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const r = await one<{ value: T }>('SELECT value FROM settings WHERE key = $1', [key]);
  return r ? r.value : fallback;
}
export async function setSetting(key: string, value: unknown) {
  await q(
    `INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value)],
  );
}

/** Who changed or sent what, and when. */
export async function audit(who: string, action: string, detail = '') {
  await q('INSERT INTO audit (who, action, detail) VALUES ($1, $2, $3)', [who, action, detail.slice(0, 2000)]);
}
