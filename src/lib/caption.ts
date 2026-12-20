// A picture's credit line, "Marisa Slick, *The Rock*, 2021, acrylic on canvas": *…* sets the title in italics.
// Everything else is plain text (escaped), so a caption can never inject markup.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A credit line in parts, "Artist, *Title*, 2021, medium, size": title, artist, then the rest. Null when it has no *title*. */
export function creditParts(t?: string) {
  const m = t?.match(/^([^*]+?),\s*\*([^*]+)\*(?:,\s*(.+))?$/);
  return m ? { by: m[1], title: m[2], details: m[3]?.replace(/(\d) x (?=\d)/g, '$1 × ') } : null;
}

export function captionHtml(text: string): string {
  return esc(text).replace(/\*([^*]+)\*/g, '<em>$1</em>');
}
