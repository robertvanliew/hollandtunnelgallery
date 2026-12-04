// A small rich text editor: bold, italic, link, two heading sizes, bulleted and numbered lists. Pasted
// text arrives as plain text (no stray fonts or colors from Word or email). The server cleans the HTML
// again on save (src/admin/server/sanitize.ts), so only these few tags can ever reach the website.
import { h, promptBox } from './ui';

const TOOLS: { cmd: string; label: string; title: string; arg?: string; style?: string }[] = [
  { cmd: 'bold', label: 'B', title: 'Bold', style: 'font-weight:800' },
  { cmd: 'italic', label: 'I', title: 'Italic', style: 'font-style:italic' },
  { cmd: 'link', label: 'Link', title: 'Make a link' },
  { cmd: 'formatBlock', arg: 'h2', label: 'Heading', title: 'Large heading' },
  { cmd: 'formatBlock', arg: 'h3', label: 'Subheading', title: 'Small heading' },
  { cmd: 'formatBlock', arg: 'p', label: 'Normal', title: 'Normal text' },
  { cmd: 'insertUnorderedList', label: '• List', title: 'Bulleted list' },
  { cmd: 'insertOrderedList', label: '1. List', title: 'Numbered list' },
];

/** Inline-only values (one paragraph, no <p>) are kept inline; multi-paragraph values use <p>. */
export function richText(value: string, onInput: (html: string) => void, a11y: { labelledBy?: string; describedBy?: string; inline?: boolean } = {}) {
  const inline = a11y.inline ?? (!!value && !/<(p|h2|h3|ul|ol)\b/i.test(value));
  const area = h('div', {
    class: 'rt-area', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true',
    'aria-labelledby': a11y.labelledBy, 'aria-describedby': a11y.describedBy, 'data-placeholder': 'Type here…',
  });
  area.innerHTML = value || '';
  const read = () => {
    let html = area.innerHTML.replace(/<div>/g, '<p>').replace(/<\/div>/g, '</p>').replace(/&nbsp;/g, ' ');
    if (area.textContent!.trim() === '' && !area.querySelector('li')) html = '';
    // A one-paragraph field stays one paragraph without <p>, as the website template expects.
    if (inline) html = html.replace(/^<p>([\s\S]*)<\/p>$/, '$1');
    return html;
  };
  area.addEventListener('input', () => onInput(read()));
  area.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = e.clipboardData?.getData('text/plain') ?? '';
    document.execCommand('insertText', false, text);
  });
  area.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); link(); }
  });
  const bar = h('div', { class: 'rt-bar', role: 'toolbar', 'aria-label': 'Text formatting' });
  const buttons: HTMLButtonElement[] = [];
  const link = async () => {
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (!range || range.collapsed || !area.contains(range.commonAncestorContainer)) {
      alert('First select the words that should become the link, then press Link.');
      return;
    }
    const url = await promptBox('Make a link', 'Web address', 'https://', 'For example https://paulienlethen.com. To remove a link, leave this empty.');
    area.focus();
    sel!.removeAllRanges();
    sel!.addRange(range);
    if (url === null) return;
    if (!url || url === 'https://') document.execCommand('unlink');
    else document.execCommand('createLink', false, /^(https?:|mailto:|tel:|\/)/i.test(url) ? url : `https://${url}`);
    onInput(read());
  };
  for (const t of TOOLS) {
    if (inline && t.cmd !== 'bold' && t.cmd !== 'italic' && t.cmd !== 'link') continue;
    const b = h('button', { type: 'button', title: t.title, 'aria-label': t.title, style: t.style, 'aria-pressed': 'false' }, t.label);
    b.addEventListener('mousedown', (e) => e.preventDefault()); // keep the selection in the text
    b.addEventListener('click', () => {
      area.focus();
      if (t.cmd === 'link') return void link();
      document.execCommand(t.cmd, false, t.arg ? `<${t.arg}>` : undefined);
      onInput(read());
      state();
    });
    b.dataset.cmd = t.cmd;
    if (t.arg) b.dataset.arg = t.arg;
    buttons.push(b);
    bar.append(b);
  }
  const state = () => {
    for (const b of buttons) {
      const c = b.dataset.cmd!;
      let on = false;
      try {
        on = c === 'formatBlock' ? document.queryCommandValue('formatBlock').toLowerCase() === b.dataset.arg : ['bold', 'italic', 'insertUnorderedList', 'insertOrderedList'].includes(c) && document.queryCommandState(c);
      } catch { /* not supported */ }
      b.setAttribute('aria-pressed', String(on));
    }
  };
  document.addEventListener('selectionchange', () => { if (area.contains(document.getSelection()?.anchorNode ?? null)) state(); });
  if (!inline) try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* old browsers */ }
  return h('div', { class: 'rt' }, bar, area);
}
