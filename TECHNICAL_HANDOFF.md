# Technical handoff: Holland Tunnel Gallery website and admin

For the developer or technical helper who looks after the site next. For how to *use* the admin, see [OWNER_GUIDE.md](OWNER_GUIDE.md). For who owns which account, see [ACCOUNTS.md](ACCOUNTS.md).

## Stack

| Part | What |
|---|---|
| Framework | Astro 7, TypeScript. Public pages are prerendered (static). Routes with `export const prerender = false` run as one Vercel function. |
| Hosting | Vercel, project connected to the GitHub repo. A push to `main` deploys production. |
| Content | JSON in git: `src/content/shows/*.json` (exhibitions, events), `src/content/artists/*.json`, `src/data/*.json` (gallery details, Home/About/Rent/Contact pages, rentals). Images in `src/assets/`, PDFs in `public/press/`. |
| Admin data | Postgres (Neon free plan, from the Vercel Marketplace): users, sessions, drafts and versions, mailing list, newsletters, inquiries, audit log, uploads waiting to be published. |
| Email | Resend: site forms (`RESEND_API_KEY`), and the admin (`ADMIN_RESEND_API_KEY`): sign-in links, inquiry replies, newsletters (Resend Broadcasts). Incoming mail: ImprovMX forwards `@hollandtunnelgallery.com` to Gmail. |
| Spam protection | Honeypot field on every form, plus Cloudflare Turnstile when its keys are set. |

### How the admin publishes

The owner edits **drafts** in Postgres. **Publish** builds the new JSON and any new images, and makes **one commit to `main`** through the GitHub API (`src/admin/server/repo.ts`). Vercel then rebuilds as for any push. The panel polls `/build.json`, which reports the deployed commit, and tells the owner when the change is live.

**Preview** force-moves a `preview` branch to "main + every unpublished draft". Vercel builds it as a preview deployment, served at `PREVIEW_URL`.

- Renaming or deleting a show writes `redirects.json` (301s, never chained), and updates the `shows` lists in artist files.
- Files are written in their existing key order, so a commit's diff shows only what changed.
- Without `GITHUB_TOKEN` and outside Vercel, the admin runs in **local mode**: publishing writes straight into the working copy (for development only).

### Daily job

`vercel.json` runs `/api/cron/daily` at 09:00 UTC (4–5 am in New York). It:

1. calls `DEPLOY_HOOK_URL`, so shows move from Upcoming to On view to Past on their dates;
2. backs up the admin database to `BACKUP_REPO`;
3. finishes any newsletter send left half-way, and pushes mailing-list changes to Resend;
4. removes expired sign-in links and sessions, and items deleted more than 30 days ago.

## Code map

| Path | What |
|---|---|
| `src/pages/admin/[...path].astro` | The admin shell: checks the session on the server, sets noindex, and loads the browser app. |
| `src/admin/client/` | Browser app (plain TypeScript, no framework). `app.ts` is the router; `views/*` are the screens; `fields.ts` builds forms from field lists; `autosave.ts` handles autosave with a copy kept in localStorage. |
| `src/pages/api/admin/[...path].ts` | Every admin API endpoint. All need a session. Changes need the `x-htg-admin: 1` header plus a same-origin `Origin`. Settings and users are Owner-only. |
| `src/admin/server/` | Server logic. `db.ts` holds the schema, created automatically on first use. Also: `auth.ts`, `content.ts` (drafts, versions, publish), `showForms.ts`, `subscribers.ts`, `resendSync.ts`, `newsletters.ts`, `inquiries.ts`, `backup.ts`. |
| `src/data/editable.ts` | Which fields of the gallery pages can be edited, with labels and help text. Add a field here to make it editable. |
| `src/pages/api/forms.ts` | The public forms: email to the gallery, store as an inquiry, newsletter signups go into the mailing list. |
| `src/pages/api/webhooks/resend.ts` | Resend events: delivery and open counts, bounces, complaints, unsubscribes. |
| `src/pages/api/media.ts` | Public, resized images for newsletters. |
| `scripts/restore-admin-backup.mjs` | Restores the database from a backup. |

## Environment variables (names only)

Set in Vercel → Project → Settings → Environment Variables (Production, and Preview where noted). Never commit values. `.env` is for local development only.

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Admin database. Set automatically when the Neon integration is added. |
| `ADMIN_OWNER_EMAIL` | The first Owner. Invited automatically, so the very first sign-in works. After that, users are managed in Settings. |
| `ADMIN_RESEND_API_KEY` | The admin's own Resend key (sign-in links, replies, newsletters). Separate from the forms key, so either can be revoked alone. Needs full access: it creates contacts, segments and broadcasts. |
| `ADMIN_FROM` | Optional. Sender for admin email. Default `Holland Tunnel Gallery <info@hollandtunnelgallery.com>`. |
| `RESEND_SEGMENT_ID` | Optional. The Resend segment holding the full list. Created automatically if missing. |
| `RESEND_WEBHOOK_SECRET` | Signing secret of the Resend webhook (below). |
| `RESEND_API_KEY`, `FORMS_FROM`, `FORMS_TO` | Existing site forms (unchanged). `FORMS_TO` is also the inbox the admin names in replies. |
| `GITHUB_TOKEN` | Publishing. Fine-grained token for this repository only, with "Contents: read and write". |
| `GITHUB_REPO`, `GITHUB_BRANCH` | Optional. Default: this repository, `main`. |
| `PREVIEW_URL` | The address of the `preview` branch deployment, e.g. Vercel's branch URL `…-git-preview-….vercel.app`. |
| `SITE_URL` | Optional. Default `https://www.hollandtunnelgallery.com`. |
| `DEPLOY_HOOK_URL` | Vercel Deploy Hook for `main` (Settings → Git → Deploy Hooks). Used by the daily rebuild. |
| `CRON_SECRET` | Any long random string. Vercel sends it to the daily job. |
| `BACKUP_REPO`, `BACKUP_GITHUB_TOKEN` | A **private** GitHub repo for nightly backups (`owner/name`), and a token with Contents read and write on that repo only. |
| `TURNSTILE_SECRET_KEY`, `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile (free). Without them the forms use the honeypot only. |
| `PUBLIC_SITE` | Existing switch: `true` makes the site indexable at launch. |

## First-time setup (about 30 minutes)

1. **Database.** Vercel → Storage → Marketplace → **Neon** → Create (free plan) → connect to this project. This sets `DATABASE_URL`. Tables are created on the first request.
2. **Resend.**
   1. Create an API key named "admin", with full access, and set it as `ADMIN_RESEND_API_KEY`.
   2. Check that the domain `hollandtunnelgallery.com` is verified (it already is for the forms).
   3. Create a webhook to `https://www.hollandtunnelgallery.com/api/webhooks/resend` with these events: `email.delivered`, `email.opened`, `email.clicked`, `email.bounced`, `email.complained`, `contact.created`, `contact.updated`, `contact.deleted`.
   4. Copy its signing secret into `RESEND_WEBHOOK_SECRET`.
3. **GitHub.** Create the fine-grained token for this repo and set `GITHUB_TOKEN`. Create a private repo for backups, then set `BACKUP_REPO` and `BACKUP_GITHUB_TOKEN`.
4. **Preview.** Push any commit to a branch named `preview` once (the admin moves it from then on). Copy that deployment's branch URL into `PREVIEW_URL`. If Vercel Deployment Protection is on, the owner must be signed in to Vercel to see it. Otherwise turn protection off for previews, or add the owner to the Vercel team.
5. **Deploy hook and cron.** Create the Deploy Hook for `main`, then set `DEPLOY_HOOK_URL` and `CRON_SECRET`.
6. **Turnstile.** Cloudflare dashboard → Turnstile → add site `hollandtunnelgallery.com` (Managed). Set both keys.
7. Set `ADMIN_OWNER_EMAIL`, then redeploy.
8. The owner signs in at `/admin`.
9. Check **Settings → Accounts**: every row should say *Connected*.

## Resend plan

The free plan covers this gallery. Marketing email (Broadcasts) is free for up to **1,000 contacts** with unlimited sends. Other email (forms, replies, sign-in links) is limited to **100 a day / 3,000 a month**. Source: <https://resend.com/pricing>.

- Newsletters are sent as Broadcasts. They carry Resend's own unsubscribe link and `List-Unsubscribe` header.
- To send to a group, the admin creates a temporary segment and deletes it after the send.
- Only one group send can be scheduled at a time: free-plan segments are limited.
- If the list grows past 1,000 contacts, the Marketing Pro plan is needed. The admin keeps working unchanged.

## DNS records

Keep these as they are. The admin adds no DNS records.

- **Website:** the apex and `www` point to Vercel (A `76.76.21.21` / CNAME `cname.vercel-dns.com`, as shown under Vercel → Domains).
- **Incoming mail (ImprovMX):** `MX mx1.improvmx.com` (10), `MX mx2.improvmx.com` (20), and SPF `v=spf1 include:spf.improvmx.com …`.
- **Sending (Resend):** the DKIM TXT record `resend._domainkey`, and the `send` subdomain's MX and SPF records, as listed under Resend → Domains.
- Keep one SPF record per name. If `@` has an SPF record, it must include both ImprovMX and anything else that sends as `@hollandtunnelgallery.com`.

Check the current values in the DNS provider (see ACCOUNTS.md) before changing anything.

## Backups and restore

- **Website content** (pages, shows, images) lives in git: every published version is a commit. To undo a publish, revert the commit on GitHub, or restore an earlier version in the admin and publish again.
- **Admin data** (mailing list, inquiries, newsletters, users, drafts) is backed up nightly as a gzipped JSON file to `BACKUP_REPO/backups/YYYY-MM-DD.json.gz`. The owner can also press **Settings → Make a backup now**.

To restore:

```sh
# download the backup file from the backup repo, then:
DATABASE_URL="postgres://…" node scripts/restore-admin-backup.mjs 2026-12-01.json.gz
# only some tables:
DATABASE_URL="postgres://…" node scripts/restore-admin-backup.mjs 2026-12-01.json.gz --tables=subscribers,suppression
```

It replaces the rows of each restored table, in one transaction, after asking for confirmation. Take a fresh backup first.

## Adding an admin user

The Owner does this in **Settings → People → Invite someone** (Editor or Owner). If nobody can sign in, set `ADMIN_OWNER_EMAIL` to the right address and redeploy: that address is invited as Owner on the next request. The last Owner can't be removed.

## Security notes

- **Sign-in:** a one-time link, valid for 20 minutes. Rate limits: 5 requests per email and 20 per IP per 15 minutes.
- **Sessions:** 30 days, in an HttpOnly, SameSite=Lax, Secure cookie. Only SHA-256 hashes of tokens are stored.
- **Requests:** every change is checked on the server (types, lengths, required fields). Rich text is cleaned against an allowlist.
- **Uploads:** the browser shrinks pictures before upload. Each request is limited to 4.4 MB (Vercel's limit is 4.5 MB). On the server, images are re-encoded and limited to 2400 px; PDFs are checked to be real PDFs and limited to 4 MB.
- **CSV:** exports are protected against formula injection.
- **Indexing:** `/admin` is `noindex`, `no-store` and `X-Frame-Options: DENY`, and both `/admin` and `/api/` are disallowed in `robots.txt`.
- **Audit log:** every sign-in, publish, send, import, deletion and user change is logged (Settings → Activity).

## Local development

```sh
npm install
echo "ADMIN_OWNER_EMAIL=you@example.com" >> .env
npm run dev   # http://localhost:4321/admin
```

Without `DATABASE_URL`, the admin uses an embedded Postgres (PGlite) in `.admin-data/` (git-ignored). Without a Resend key, emails are written to `.admin-data/outbox/` as HTML files: open the newest one for the sign-in link. Without `GITHUB_TOKEN`, Publish writes into the working copy. Don't commit test edits.

`npx astro check` currently reports 3 errors that predate the admin (in `src/content.config.ts` and `ShareProfile.astro`). The build is unaffected.
