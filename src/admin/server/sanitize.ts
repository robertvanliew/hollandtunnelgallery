// Rich text from the panel's editor is reduced to a small set of tags before it is stored or published:
// p h2 h3 strong em a(href) ul ol li br. Everything else is dropped (its text kept), attributes are
// removed except a safe href, and tags are balanced. Runs on the server for every save.

const ALLOWED = new Set(['p', 'h2', 'h3', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'br']);
const RENAME: Record<string, string> = { b: 'strong', i: 'em', h1: 'h2', h4: 'h3', h5: 'h3', h6: 'h3', div: 'p' };
const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'template', 'noscript', 'svg', 'math', 'head', 'title']);
const VOID = new Set(['br']);

const escText = (s: string) => s.replace(/&(?!(#\d+|#x[0-9a-f]+|[a-z]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function safeHref(raw: string): string | null {
  const v = raw.trim().replace(/&amp;/g, '&');
  if (/^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(v)) return v;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) return `https://${v}`; // "paulienlethen.com" -> https://
  return null;
}

export function sanitizeRich(html: string): string {
  if (!html) return '';
  const out: string[] = [];
  const stack: string[] = [];
  let dropping: string | null = null;
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|([^<]+)|</g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [tok, rawName, attrs, text] = m;
    if (tok.startsWith('<!--')) continue;
    if (text !== undefined || tok === '<') {
      if (!dropping) out.push(escText(text ?? '&lt;'));
      continue;
    }
    let name = rawName.toLowerCase();
    const closing = tok.startsWith('</');
    if (dropping) {
      if (closing && name === dropping) dropping = null;
      continue;
    }
    if (DROP_WITH_CONTENT.has(name)) {
      if (!closing && !tok.endsWith('/>')) dropping = name;
      continue;
    }
    name = RENAME[name] ?? name;
    if (!ALLOWED.has(name)) continue;
    if (VOID.has(name)) {
      if (!closing) out.push('<br>');
      continue;
    }
    if (closing) {
      const i = stack.lastIndexOf(name);
      if (i === -1) continue;
      while (stack.length > i) out.push(`</${stack.pop()}>`);
      continue;
    }
    // Block tags close an open paragraph/heading first (no <p> inside <p>).
    if (['p', 'h2', 'h3', 'ul', 'ol'].includes(name)) {
      const i = stack.findLastIndex((t) => t === 'p' || t === 'h2' || t === 'h3');
      if (i !== -1) while (stack.length > i) out.push(`</${stack.pop()}>`);
    }
    if (name === 'a') {
      const href = attrs.match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const url = href ? safeHref(href[2] ?? href[3] ?? href[4] ?? '') : null;
      if (!url) continue; // a link without a safe address keeps its text only
      out.push(`<a href="${escAttr(url)}">`);
    } else out.push(`<${name}>`);
    stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out
    .join('')
    .replace(/<(p|h2|h3|li|strong|em)>\s*<\/\1>/g, '') // empty elements
    .replace(/(<br>\s*)+(<\/(p|li|h2|h3)>)/g, '$2') // trailing breaks
    .trim();
}

/** Walks a data object and sanitizes every value at a `richtext` field, following the descriptors. */
import type { Field } from '../../lib/fields';
export function sanitizeByFields(data: any, fields: Field[]): any {
  if (!data || typeof data !== 'object') return data;
  const out: any = Array.isArray(data) ? [...data] : { ...data };
  for (const f of fields) {
    const v = out[f.key];
    if (v === undefined) continue;
    if (f.type === 'richtext' && typeof v === 'string') out[f.key] = sanitizeRich(v);
    else if (f.type === 'group') out[f.key] = sanitizeByFields(v, f.fields);
    else if (f.type === 'list' && Array.isArray(v)) out[f.key] = v.map((item) => sanitizeByFields(item, f.fields));
  }
  return out;
}
