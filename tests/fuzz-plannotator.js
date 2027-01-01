import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const build = (...args) => execFileSync('nix', ['build', '--offline', '--no-link', '--print-out-paths', ...args],
  { encoding: 'utf8' }).trim();
const plugin = build('../#herdr-plugin-annotate');
const bombadil = build('--impure', '--expr',
  '(builtins.getFlake (toString ../.)).inputs.skills.packages.${builtins.currentSystem}.bombadil') + '/bin/bombadil';
const home = process.platform === 'darwin'
  ? 'darwinConfigurations.mut1ny.config.home-manager.users.michael'
  : 'homeConfigurations."dev@dev-01".config';
const config = build(`../#${home}.xdg.configFile."plannotator-tui/config.toml".source`);
const dir = mkdtempSync(`${tmpdir()}/plannotator-traces-`);
console.log(`Traces: ${dir}`);
writeFileSync(`${dir}/fixture.md`, `\`\`\`mermaid
flowchart TD
  Input --> Output
\`\`\`

[Hyperlink](https://example.org) and \`Inline\`

> Quoted

\`\`\`
Fenced
\`\`\`

- List

  \`\`\`
  Nested
  \`\`\`

| Alpha | Beta |
| --- | --- |
| North | South |

\`\`\`mermaid
unsupported Diagram
\`\`\`
`);

const options = { cwd: dir, stdio: 'inherit', env: { HOME: dir, PATH: process.env.PATH,
  TERM: 'xterm-256color', COLORTERM: 'truecolor', PLANNOTATOR_TUI_CONFIG: config } };
const app = `${plugin}/bin/plannotator-tui.exe`;
function fuzz(name, columns, target) {
  execFileSync(bombadil, ['terminal', 'fuzz', '--exit-on-violation', '--time-limit-fuzz', '30s',
    '--time-limit-run', '5s', '--specification', fileURLToPath(new URL('plannotator.spec.ts', import.meta.url)),
    // Allow the initial diagram wait (layout::DIAGRAM_WAIT) before sampling
    // a resize. A 10 ms pause can leave the previous frame on the new grid.
    '--quiescence-timeout-ms', '50', '--columns', columns, '--output-path', `${dir}/${name}.bin`, '--', app, target], options);
}
fuzz('file', '100', 'fixture.md');
execFileSync(app, ['--annotate', 'fixture.md', 'Quoted', 'NoteBody', 'comment'], options);
fuzz('folder', '160', '.');

// A time limit can expire before the first paint. Require both modes in captured frames.
const counts = { source: 0, drawing: 0, tree: 0, hiddenTree: 0, rail: 0, idleNote: 0 };
for (const trace of readdirSync(dir).filter(name => name.endsWith('.bin'))) {
  const reader = spawn(bombadil, ['trace', '--json', `${dir}/${trace}`]);
  const closed = once(reader, 'close');
  for await (const line of createInterface({ input: reader.stdout })) {
    const { metadata } = JSON.parse(line);
    const frame = metadata.snapshots?.find(s => s.name === 'document')?.value;
    if (frame?.ready) counts[frame.drawing ? 'drawing' : 'source']++;
    const panes = metadata.snapshots?.find(s => s.name === 'panes')?.value;
    if (panes?.tree) counts.tree++;
    if (panes && !panes.treeVisible) counts.hiddenTree++;
    if (panes?.rail) counts.rail++;
    if (panes && !panes.rail && !panes.selected) counts.idleNote++;
  }
  assert.equal((await closed)[0], 0);
}
console.log(counts);
assert.ok(Object.values(counts).every(n => n > 0), 'missing diagram or focus state in traces');
