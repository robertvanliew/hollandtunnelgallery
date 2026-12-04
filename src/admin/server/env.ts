// Environment for the admin panel. Read at request time (never baked into the build), so values can
// be changed in Vercel without code changes. Names only are documented in TECHNICAL_HANDOFF.md.
import { getSecret } from 'astro:env/server';

export const env = (name: string): string | undefined => {
  const v = getSecret(name) ?? process.env[name];
  return v && v.trim() ? v.trim() : undefined;
};

export const isProd = () => !!process.env.VERCEL && process.env.VERCEL_ENV === 'production';

/** Sender for everything the panel sends: newsletters, replies, login links. */
export const fromAddress = () => env('ADMIN_FROM') ?? 'Holland Tunnel Gallery <info@hollandtunnelgallery.com>';
export const galleryInbox = () => env('FORMS_TO') ?? 'info@hollandtunnelgallery.com';
/** The panel's own Resend key (spec: a separate key from the site's forms). Falls back to the forms key. */
export const resendKey = () => env('ADMIN_RESEND_API_KEY') ?? env('RESEND_API_KEY');
export const siteUrl = () => env('SITE_URL') ?? 'https://www.hollandtunnelgallery.com';
