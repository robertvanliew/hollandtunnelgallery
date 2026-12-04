// Restores the admin panel's database from a daily backup (see TECHNICAL_HANDOFF.md, "Backups").
//
//   1. Download the backup file (backups/YYYY-MM-DD.json.gz) from the backup repository.
//   2. DATABASE_URL="postgres://..." node scripts/restore-admin-backup.mjs path/to/2026-12-01.json.gz
//      Add --yes to skip the question. Add --tables=subscribers,suppression to restore only some tables.
//
// It REPLACES the rows of each restored table with the backup's rows (in one transaction), so take
// a fresh backup first if the current data might matter. Restoring is itself reversible that way.
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline/promises';
import { neon } from '@neondatabase/serverless';

const file = process.argv.find((a) => a.endsWith('.json.gz') || a.endsWith('.json'));
const yes = process.argv.includes('--yes');
const only = process.argv.find((a) => a.startsWith('--tables='))?.slice(9).split(',');
if (!file || !process.env.DATABASE_URL) {
  console.error('Usage: DATABASE_URL=... node scripts/restore-admin-backup.mjs <backup.json.gz> [--tables=a,b] [--yes]');
  process.exit(1);
}
const raw = fs.readFileSync(file);
const backup = JSON.parse((file.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString('utf8'));
// Parents before children, so foreign keys are satisfied.
const ORDER = ['users', 'groups', 'subscribers', 'subscriber_groups', 'suppression', 'newsletters', 'newsletter_events',
  'inquiries', 'inquiry_messages', 'content', 'versions', 'uploads', 'publishes', 'settings', 'audit'];
const tables = ORDER.filter((t) => backup.tables[t] && (!only || only.includes(t)));
console.log(`Backup from ${backup.created_at}`);
for (const t of tables) console.log(`  ${t}: ${backup.tables[t].length} rows`);
if (!yes) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question('Replace these tables in the database? Type "restore" to continue: ');
  rl.close();
  if (a.trim() !== 'restore') process.exit(0);
}
const sql = neon(process.env.DATABASE_URL);
const value = (v) => (v && typeof v === 'object' && '$base64' in v ? Buffer.from(v.$base64, 'base64') : v && typeof v === 'object' ? JSON.stringify(v) : v);
const statements = [];
for (const t of [...tables].reverse()) statements.push(sql.query(`DELETE FROM ${t}`));
for (const t of tables) {
  for (const row of backup.tables[t]) {
    const cols = Object.keys(row);
    statements.push(sql.query(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, cols.map((c) => value(row[c]))));
  }
}
await sql.transaction(statements);
// Keep id sequences ahead of the restored rows.
for (const t of tables) {
  await sql.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT max(id) FROM ${t}), 1)) WHERE pg_get_serial_sequence('${t}', 'id') IS NOT NULL`).catch(() => {});
}
console.log('Restored.');
