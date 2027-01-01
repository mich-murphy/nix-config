import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { after, test } from 'node:test';
import { generators as g } from '@hegeldev/hegel';
import { property } from './property.js';

const plugin = execFileSync('nix', ['build', '--offline', '--no-link', '--print-out-paths',
  '../#herdr-plugin-annotate'], { encoding: 'utf8' }).trim();
const home = mkdtempSync(`${tmpdir()}/annotate-`);
after(() => rmSync(home, { recursive: true, force: true }));
const config = `${home}/config.toml`;
const document = `${home}/graph.md`;
function run(...args) {
  const result = spawnSync(`${plugin}/bin/plannotator-tui.exe`, args, {
    cwd: home, encoding: 'utf8', env: { HOME: home, PLANNOTATOR_TUI_CONFIG: config },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

const roles = ['code', 'code-block', 'link', 'quote', 'border'];
const color = g.oneOf(
  g.sampledFrom(['reset', 'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'gray',
    'dark-gray', 'light-red', 'light-green', 'light-yellow', 'light-blue', 'light-magenta', 'light-cyan', 'white']),
  g.integers({ minValue: 0, maxValue: 255 }),
  g.integers({ minValue: 0, maxValue: 255 }).map(String),
  g.integers({ minValue: 0, maxValue: 0xffffff }).map(n => `#${n.toString(16).toUpperCase().padStart(6, '0')}`),
);

property('colour-roles-round-trip', tc => {
  const selected = roles.filter(() => tc.draw(g.booleans()));
  const entries = selected.map(role => [role, tc.draw(color)]);
  const theme = tc.draw(g.sampledFrom(['light', 'dark', 'auto']));
  const input = entries.map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join('\n');
  writeFileSync(config, `[ui]\ntheme = "${theme}"\n[colors]\n${input}\n`);
  const first = run('config');
  assert.equal(first.status, 0, first.stderr);
  const section = first.stdout.split('[colors]\n')[1]?.split('\n[')[0] ?? '';
  const printed = Object.fromEntries([...section.matchAll(/^([\w-]+) = "([^"]+)"$/gm)].map(([, k, v]) => [k, v]));
  assert.deepEqual(printed, Object.fromEntries(entries.map(([k, v]) => [k, String(v).toLowerCase()])));
  writeFileSync(config, first.stdout);
  const again = run('config');
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.stdout, first.stdout);
});

property('colour-roles-reject-invalid-values', tc => {
  const role = tc.draw(g.sampledFrom(roles));
  const invalid = tc.draw(g.oneOf(g.integers({ maxValue: -1 }), g.integers({ minValue: 256 }),
    g.text().map(s => `#not-rgb${s}`)));
  // JSON allows a literal DEL; TOML needs the escape to reach color validation.
  const value = JSON.stringify(invalid).replaceAll('\x7f', '\\u007f');
  writeFileSync(config, `[colors]\naccent = "green"\n${role} = ${value}\n`);
  const result = run('config');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /unknown color/);
  assert.equal(result.stdout, '');
});

function snapshot(width) {
  const result = run('--snapshot', document, String(width), '32', '0');
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

for (const [kind, body, drawing] of [
  ['sequence', 'sequenceDiagram\nAlpha->>Beta: Example', /│ Alpha │ +│ Beta │[^]*Example[^]*►/],
  ['state', 'stateDiagram-v2\nAlpha --> Beta', /│ Alpha │[^]*▼[^]*│ Beta │/],
]) {
  test(`mermaid-${kind}-draws`, () => {
    writeFileSync(config, '[ui]\ndoc_width = 0\n');
    writeFileSync(document, `\`\`\`mermaid\n${body}\n\`\`\`\n`);
    assert.match(snapshot(100), drawing);
  });
}

for (const [kind, prefix, body] of [
  ['malformed', '', 'Alpha -->'],
  ['list', '  ', 'Alpha --> Beta'],
  ['quote', '> ', 'Alpha --> Beta'],
]) {
  test(`mermaid-${kind}-shows-source`, () => {
    const lines = ['```mermaid', 'flowchart TD', body, '```'].map(line => prefix + line);
    if (kind === 'list') lines.unshift('- item', '');
    writeFileSync(config, '[ui]\ndoc_width = 0\n');
    writeFileSync(document, lines.join('\n'));
    const frame = snapshot(100);
    assert.ok(frame.includes('flowchart TD') && frame.includes(body), frame);
    assert.doesNotMatch(frame, /▼/);
  });
}

property('mermaid-width-fallback', tc => {
  const id = tc.draw(g.integers({ minValue: 0 }));
  const from = `Start${String(id).padStart(24, '0')}`;
  const to = `End${id}`;
  const edge = `${from} --> ${to}`;
  writeFileSync(config, '[ui]\ndoc_width = 0\n');
  writeFileSync(document, `\`\`\`mermaid\nflowchart TD\n${edge}\n\`\`\`\n`);
  const wide = snapshot(tc.draw(g.integers({ minValue: 80, maxValue: 160 })));
  assert.match(wide, new RegExp(`│ ${from} │[^]*▼[^]*│ ${to} │`));
  assert.doesNotMatch(wide, /flowchart TD/);
  const narrow = snapshot(tc.draw(g.integers({ minValue: 20, maxValue: from.length })));
  assert.ok(narrow.replace(/mermaid|[▍▐\s]/g, '').includes(`flowchartTD${from}-->${to}`), narrow);
  assert.doesNotMatch(narrow, /▼/);
});
