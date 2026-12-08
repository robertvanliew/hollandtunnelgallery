// A picture's credit line, "Marisa Slick, *The Rock*, 2021, acrylic on canvas": *…* sets the title in italics.
// Everything else is plain text (escaped), so a caption can never inject markup.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function captionHtml(text: string): string {
  return esc(text).replace(/\*([^*]+)\*/g, '<em>$1</em>');
}
