// Shared email frame for everything the panel sends: login links, inquiry replies and newsletters.
// Same look as the site's form emails (src/lib/email.ts): ink band with the HTG lockup image, orange
// rule, white card, square corners. Tables and inline styles only, for Gmail, Apple Mail and Outlook.
import { esc } from '../../lib/email';
import { ADDRESS_LINE } from './galleryInfo';

export const INK = '#111111';
export const ORANGE = '#E75D18';
export const PAPER = '#FAF8F6';
export const LABEL = '#5E5555';
export const BORDER = '#E4DEDA';
export const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
export const P = (size: number, line: number, extra = '') =>
  `font-family:${SANS};font-size:${size}px;line-height:${line}px;${extra}`;

export function frame(o: { origin: string; title: string; preview: string; card: string; footer: string; cardPadding?: string }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<meta name="format-detection" content="telephone=no, address=no, email=no, date=no">
<title>${esc(o.title)}</title>
<style>
  @media (max-width: 620px) { .px { padding-left: 18px !important; padding-right: 18px !important; } .stack { display:block !important; width:100% !important; } }
  a { color: ${INK}; }
</style>
</head>
<body style="margin:0;padding:0;background-color:${PAPER};">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${esc(o.preview)}${'&zwnj;&nbsp;'.repeat(60)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${PAPER};">
<tr><td align="center" style="padding:24px 12px 40px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td class="px" style="background-color:${INK};padding:24px 28px;">
      <a href="${o.origin}/" style="text-decoration:none;"><img src="${o.origin}/brand/email-header.png" width="403" height="58" alt="Holland Tunnel Gallery, founded by Paulien Lethen"
        style="display:block;border:0;width:403px;max-width:100%;height:auto;${P(18, 24, `font-weight:700;color:${ORANGE};`)}"></a>
    </td></tr>
    <tr><td style="background-color:${ORANGE};height:4px;line-height:4px;font-size:0;">&nbsp;</td></tr>
    <tr><td class="px" style="background-color:#ffffff;padding:${o.cardPadding ?? '30px 28px 26px'};border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};border-bottom:3px solid ${INK};">${o.card}
    </td></tr>
    <tr><td style="padding:18px 4px 0;${P(12, 19, `color:${LABEL};`)}">${o.footer}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

export const button = (href: string, text: string) => `
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:22px;"><tr>
        <td style="background-color:${ORANGE};">
          <a href="${esc(href)}" style="display:inline-block;padding:14px 24px;${P(14, 16, 'font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#ffffff;text-decoration:none;')}">${esc(text)}</a>
        </td>
      </tr></table>`;

export const footerAddress = (address: string) =>
  `Holland Tunnel Gallery · founded by Paulien Lethen · ${esc(address)}`;

/** A short branded email: title, plain paragraphs (escaped), optional button. */
export function simpleEmail(o: { origin: string; title: string; paragraphs: string[]; button?: { href: string; text: string } }) {
  const card = `
      <h1 style="margin:0;${P(24, 30, `font-weight:700;color:${INK};`)}">${esc(o.title)}</h1>
      ${o.paragraphs.map((p) => `<p style="margin:14px 0 0;${P(16, 25, `color:${INK};`)}">${esc(p).replace(/\r?\n/g, '<br>')}</p>`).join('')}
      ${o.button ? button(o.button.href, o.button.text) : ''}`;
  return frame({ origin: o.origin, title: o.title, preview: o.paragraphs[0] ?? o.title, card, footer: footerAddress(ADDRESS_LINE()) });
}
