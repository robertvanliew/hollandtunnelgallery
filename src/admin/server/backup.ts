// Daily backup of everything the panel keeps in its database: mailing list, do-not-email list,
// groups, newsletters, inquiries, drafts and versions, users, settings, audit log, and pictures not
// yet published. (Published pictures and pages are in the site's Git repository, which keeps its own
// full history.) The backup is one gzipped JSON file per day, committed to a separate private GitHub
// repository (BACKUP_REPO). Restore: scripts/restore-admin-backup.mjs (see TECHNICAL_HANDOFF.md).
import { gzipSync } from 'node:zlib';
import { audit, q } from './db';
import { env } from './env';

export const TABLES = [
  'users', 'groups', 'subscribers', 'subscriber_groups', 'suppression', 'newsletters', 'newsletter_events',
  'inquiries', 'inquiry_messages', 'content', 'versions', 'uploads', 'publishes', 'settings', 'audit',
] as const;

export async function makeBackup() {
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const rows = await q(`SELECT * FROM ${t}${t === 'uploads' ? ' WHERE published_at IS NULL' : ''}${t === 'audit' ? ` WHERE at > now() - interval '400 days'` : ''}`);
    data[t] = rows.map((r) => {
      const o: Record<string, unknown> = { ...r };
      for (const [k, v] of Object.entries(o)) if (v instanceof Uint8Array) o[k] = { $base64: Buffer.from(v).toString('base64') };
      return o;
    });
  }
  const body = JSON.stringify({ version: 1, created_at: new Date().toISOString(), tables: data });
  return gzipSync(body);
}

export async function runBackup(): Promise<string> {
  const gz = await makeBackup();
  const day = new Date().toISOString().slice(0, 10);
  const path = `backups/${day}.json.gz`;
  const repo = env('BACKUP_REPO');
  const token = env('BACKUP_GITHUB_TOKEN') ?? env('GITHUB_TOKEN');
  if (!repo || !token) {
    if (process.env.VERCEL) throw new Error('Backups are not set up (BACKUP_REPO).');
    const fs = await import('node:fs');
    fs.mkdirSync('.admin-data/backups', { recursive: true });
    fs.writeFileSync(`.admin-data/${path}`, gz);
    return `.admin-data/${path}`;
  }
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'htg-admin', 'X-GitHub-Api-Version': '2022-11-28' };
  const existing = await fetch(url, { headers });
  const sha = existing.ok ? ((await existing.json()) as { sha: string }).sha : undefined;
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: `Backup ${day}`, content: gz.toString('base64'), ...(sha ? { sha } : {}) }),
  });
  if (!res.ok) throw new Error(`Backup upload failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  await audit('system', 'Daily backup', `${path} (${Math.round(gz.length / 1024)} KB)`);
  return `${repo}/${path}`;
}
