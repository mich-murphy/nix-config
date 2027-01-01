import { always } from '@antithesishq/bombadil';
import { actions, Attributes, extract, type Color } from '@antithesishq/bombadil/terminal';
export { exitSuccess, noReplacementChars } from '@antithesishq/bombadil/terminal/defaults';

function color(fg: Color) {
  if (fg === 'None') return 'reset';
  if ('Palette' in fg) return String(fg.Palette);
  return [fg.RGB.r, fg.RGB.g, fg.RGB.b].map(n => n.toString(16).padStart(2, '0')).join('');
}

// The second fixture opens a folder with one note on block 3. Read focus from the key hints,
// independently of the border color. Below 120 columns Plannotator hides the
// tree unless focused (app/draw.rs). A resize can precede the very first paint.
const panes = extract(({ grid }) => {
  const text = Array.from({ length: grid.size.rows }, (_, i) => grid.rowText(i));
  const row = text.findIndex(line => line.includes('NoteBody'));
  if (row < 0) return null;
  const footer = text.join('\n');
  const bars = grid.row(row).filter(cell => cell.contents === '│').map(({ style }) => {
    return { rgb: color(style.foregroundColor), bold: Attributes.has(style, Attributes.Bold) };
  });
  const tree = footer.includes('enter open');
  return { bars, tree, treeVisible: tree || Number(grid.size.columns) >= 120, rail: footer.includes('e edit'),
    selected: footer.includes('block 3/7') };
});

export const treeBorder = always(() => {
  const p = panes.current;
  if (!p) return true;
  if (!p.treeVisible) return p.bars.length === 2;
  return p.bars.length === 3 && p.bars[0].rgb === (p.tree ? '7aa2f7' : '737aa2');
});

export const noteBorder = always(() => {
  const p = panes.current;
  return !p || (p.bars.length === (p.treeVisible ? 3 : 2) && p.bars.slice(-2).every(b =>
    b.rgb === (p.rail || p.selected ? 'e0af68' : '737aa2') && b.bold === p.rail));
});

// Navigate and reflow the document without sending feedback, running an editor or using the clipboard.
export const navigate = actions(() => [
  { TypeText: { Regexp: '[gjkGT\\t]' } },
  { Resize: { columns: panes.current ? [80, 200] : [80, 160], rows: [36, 60] } },
  { Wait: {} },
]);

const document = extract(({ grid }) => {
  const rows = Array.from({ length: grid.size.rows }, (_, i) => grid.rowText(i));
  function styles(word: string) {
    const row = rows.findIndex(line => line.includes(word));
    if (row === -1) return [];
    const start = rows[row].indexOf(word);
    return grid.row(row).slice(start, start + word.length).map(({ style }) => {
      return { color: color(style.foregroundColor), italic: Attributes.has(style, Attributes.Italic), underline: style.underline };
    });
  }
  const text = rows.join('\n');
  return {
    link: styles('Hyperlink'), quote: styles('Quoted'), inline: styles('Inline'),
    fenced: styles('Fenced'), nested: styles('Nested'), border: styles('┌───────┬───────┐'),
    fallback: styles('unsupported Diagram'), source: styles('Input --> Output'),
    drawing: text.includes('│ Input │') && text.includes('▼') && text.includes('│ Output │'),
    ready: text.includes(' annotations') && text.includes('Review ▾'),
  };
});

// Pin the Tokyo Night roles from modules/home/herdr.nix, not the renderer's own defaults.
export const links = always(() => document.current.link.every(s => s.color === '1abc9c' && s.underline === 'Single'));
export const quotes = always(() => document.current.quote.every(s => s.color === '565f89' && s.italic));
export const inlineCode = always(() => document.current.inline.every(s => s.color === '7aa2f7'));
export const codeBlocks = always(() => [...document.current.fenced, ...document.current.nested]
  .every(s => s.color === 'reset'));
export const tables = always(() => document.current.border.every(s => s.color === '737aa2'));
export const mermaidSource = always(() => [...document.current.source, ...document.current.fallback]
  .every(s => s.color === 'reset'));

// Both forms fit at the smallest generated size. A fallback must preserve the source.
export const content = always(() => {
  const d = document.current;
  return !d.ready || [d.link, d.quote, d.inline, d.fenced, d.nested, d.border, d.fallback].every(cells => cells.length > 0);
});
export const diagramMode = always(() => !document.current.ready ||
  document.current.drawing !== (document.current.source.length > 0));
