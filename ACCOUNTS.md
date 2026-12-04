# Accounts checklist

Every outside account the website and its email depend on. For each one:

- write down who owns it now;
- move ownership to the gallery's own login (the gallery Gmail account is the natural choice);
- tick it off.

The goal: the gallery owns every account, and a developer is at most an invited member who can be removed.

Keep passwords in a password manager, not in this file. This file is in the website's code.

| ✓ | Service | What it does | Owner now | Login email | 2-step login on? |
|---|---|---|---|---|---|
| ☐ | Domain registrar | Owns `hollandtunnelgallery.com`. Renews yearly | | | |
| ☐ | DNS | Points the domain at Vercel, ImprovMX and Resend | | | |
| ☐ | Vercel | Hosts the website and admin, rebuilds, runs the daily job | | | |
| ☐ | GitHub | Keeps the code and content, with history; backup repo | | | |
| ☐ | Neon (via Vercel) | Admin database | | | |
| ☐ | Resend | Sends forms, replies, sign-in links, newsletters | | | |
| ☐ | ImprovMX | Forwards `@hollandtunnelgallery.com` email to Gmail | | | |
| ☐ | Gmail | The gallery inbox | | | |
| ☐ | Analytics | Visitor numbers (if used) | | | |
| ☐ | Cloudflare Turnstile | Spam protection on forms | | | |
| ☐ | Mailchimp | Old list. Close it after the import and the first newsletter | | | |

## How to transfer each one

**Domain registrar.** Sign in at the registrar. Then either:

- change the account's email and contact details to the gallery's, or
- start an "account transfer" or "change of registrant" to a new account the gallery creates.

Turn on **auto-renew** with a card the gallery controls. Check the expiry date. A lapsed domain takes the website *and* the email down.

**DNS.** Usually managed at the registrar, in which case it moves with the domain. If it is managed elsewhere (Vercel or Cloudflare, for example), move that account the same way. Export or screenshot every record before any change; see TECHNICAL_HANDOFF.md, "DNS records".

**Vercel.**

1. The gallery creates a Vercel account with its own email.
2. Project → Settings → **Transfer project** to the gallery's account. A free Hobby account is enough for this site.
3. Check that the environment variables, the Neon database, domains and crons came along.
4. Remove the developer.

**GitHub.**

1. The gallery creates a GitHub account.
2. Repository → Settings → **Transfer ownership** for the website repo and the backup repo.
3. Reconnect the Vercel project to the repo if asked.
4. Create new `GITHUB_TOKEN` and `BACKUP_GITHUB_TOKEN` tokens from the gallery's account, and replace them in Vercel.

**Neon.** Created through Vercel, so it moves with the Vercel project. Check under Vercel → Storage.

**Resend.**

1. Sign in, Settings → Team → **invite the gallery's email as Owner**.
2. Sign in as the gallery and remove the developer.
3. Create new API keys (`RESEND_API_KEY`, `ADMIN_RESEND_API_KEY`), replace them in Vercel, and delete the old ones.

**ImprovMX.** Sign in, change the account email to the gallery's (Settings → Account), or add the gallery as owner. Check the forwarding rule still points to the gallery Gmail.

**Gmail.**

- The gallery should own the password and the recovery phone and email.
- Turn on 2-step verification.
- Remove any recovery details that belong to a former helper.

**Analytics** (e.g. Google Analytics, Vercel Analytics, Plausible). Add the gallery's account as an administrator, then remove the developer. Vercel Analytics moves with the Vercel project.

**Cloudflare Turnstile.**

1. The gallery creates a free Cloudflare account and adds a Turnstile site.
2. Replace `TURNSTILE_SECRET_KEY` and `PUBLIC_TURNSTILE_SITE_KEY` in Vercel and redeploy.
3. Delete the old widget.

**Mailchimp.**

1. After the list is imported and a newsletter has gone out from the admin, export the audience once more and keep the zip as an archive.
2. Then downgrade or close the account so it stops billing.

## After every transfer

- In the admin, **Settings → Accounts the website depends on**: each row should still say *Connected*.
- Send a test from the website's contact form, and a test newsletter to yourself.
