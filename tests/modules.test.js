import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { generators as g } from '@hegeldev/hegel';
import { identifier, property, system } from './property.js';

const nixpkgs = execFileSync('nix', ['eval', '--offline', '--impure', '--raw', '--expr',
  '(builtins.getFlake (toString ../.)).inputs.nixpkgs.outPath'], { encoding: 'utf8' });

function evaluate(surface, data) {
  return JSON.parse(execFileSync('nix-instantiate', [
    '--eval', '--strict', '--json', 'modules.nix', '--argstr', 'nixpkgs', nixpkgs,
    '--argstr', 'input', JSON.stringify({ surface, ...data }),
  ]));
}

property('activation-references', tc => {
  const names = [...tc.draw(g.sets(identifier))].sort();
  const edge = g.sampledFrom([...names, 'missing.step']);
  const entries = names.map(() => tc.draw(g.record({ before: g.arrays(edge), after: g.arrays(edge) })));
  const activation = Object.fromEntries(names.map((name, i) => [name, entries[i]]));
  const expected = entries.map(({ before, after }) =>
    [...before, ...after].every(name => names.includes(name)));
  assert.deepEqual(evaluate('home', { activation }), expected);
});

const kinds = ['services', 'timers', 'sockets', 'paths', 'targets', 'slices', 'mounts', 'automounts'];
const keys = ['After', 'Before', 'BindsTo', 'PartOf', 'Requires', 'Requisite', 'Wants',
  'BindTo', 'Upholds', 'Conflicts', 'OnSuccess', 'OnFailure', 'PropagatesReloadTo', 'PropagateReloadTo',
  'ReloadPropagatedFrom', 'PropagateReloadFrom', 'PropagatesStopTo', 'StopPropagatedFrom', 'JoinsNamespaceOf',
  'RequiresOverridable', 'RequisiteOverridable'];
const forbidden = g.sampledFrom([
  'local-fs.target', 'multi-user.target', 'network-online.target', 'network-pre.target',
  'network.target', 'nss-lookup.target', 'remote-fs.target', 'sysinit.target', 'time-sync.target',
]);
const allowed = g.oneOf(g.sampledFrom(['default.target', 'basic.target', 'my-network.target']),
  identifier.map(name => `custom-${name}.target`));

function relation(kind, key, value) {
  const Unit = { Description: 'network.target', [key]: value };
  return evaluate('home', { units: { [kind]: { example: { Unit } } } });
}

property('unit-relations', tc => {
  const kind = tc.draw(g.sampledFrom(kinds));
  const key = tc.draw(g.sampledFrom(keys));
  const token = g.oneOf(allowed.map(name => ({ name, valid: true })),
    forbidden.map(name => ({ name, valid: false })));
  const groups = tc.draw(g.arrays(g.arrays(token)));
  const lines = groups.map(group => group.map(t => t.name).join('  '));
  const value = tc.draw(g.booleans()) ? lines : lines.join(' ');
  assert.deepEqual(relation(kind, key, value), [groups.flat().every(t => t.valid)]);
});

property('unit-whitespace', tc => {
  const separator = tc.draw(g.text({ alphabet: ' \t', minSize: 1 }));
  const kind = tc.draw(g.sampledFrom(kinds));
  const key = tc.draw(g.sampledFrom(keys));
  const prefix = tc.draw(allowed) + separator;
  assert.deepEqual(relation(kind, key, prefix + tc.draw(allowed)), [true]);
  assert.deepEqual(relation(kind, key, prefix + tc.draw(forbidden)), [false]);
});

property('unit-families', tc => {
  const kind = tc.draw(g.sampledFrom(kinds));
  assert.deepEqual(relation(kind, 'After', tc.draw(allowed)), [true]);
  assert.deepEqual(relation(kind, 'After', tc.draw(forbidden)), [false]);
});

property('unit-directives', tc => {
  const directive = tc.draw(g.sampledFrom(keys));
  assert.deepEqual(relation('services', directive, tc.draw(allowed)), [true]);
  assert.deepEqual(relation('services', directive, tc.draw(forbidden)), [false]);
});

const profile = '/nix/var/nix/profiles/';
const executable = g.record({
  root: g.sampledFrom([profile, '/nix/var/nix/profiles-old/', '/nix/store/', '/bin/', '/', '',
    'nix/var/nix/profiles/', '/bin/../nix/var/nix/profiles/']),
  name: identifier,
});
const pathOf = ({ root, name }) => `${root}${name}`;

function jobsFor(kind, serviceConfig) {
  const jobs = { daemons: {}, agents: {}, user: { agents: {} } };
  const collection = kind === 'user.agents' ? jobs.user.agents : jobs[kind];
  collection.example = { serviceConfig };
  return jobs;
}

const collection = g.sampledFrom(['daemons', 'agents', 'user.agents']);
property('launchd-program', tc => {
  const program = tc.draw(g.oneOf(executable, g.sampledFrom([null, undefined])));
  const args = tc.draw(g.oneOf(g.arrays(executable), g.sampledFrom([null, undefined])));
  const jobs = jobsFor(tc.draw(collection), {
    Program: program && pathOf(program), ProgramArguments: args && args.map(pathOf),
  });
  assert.deepEqual(evaluate('darwin', { jobs }), [(program ?? args?.[0])?.root !== profile]);
});

property('launchd-spelling', tc => {
  const separator = g.sampledFrom(['/', '//', '/./', '///.//./']);
  const dir = tc.draw(g.sampledFrom(['profiles', 'profiles-old']));
  const suffix = tc.draw(g.oneOf(identifier, g.sampledFrom(['', 'bin/../tool'])));
  const path = ['nix', 'var', 'nix', dir, suffix].map(part => tc.draw(separator) + part).join('');
  const job = tc.draw(g.booleans()) ? { Program: path } : { ProgramArguments: [path] };
  assert.deepEqual(evaluate('darwin', { jobs: jobsFor(tc.draw(collection), job) }), [dir !== 'profiles']);
});

property('live-file-source', tc => {
  const checkout = tc.draw(g.booleans()) ? null : `/Users/${tc.draw(identifier)}/my checkout`;
  const existing = tc.draw(g.booleans());
  const path = existing ? tc.draw(g.sampledFrom(['config/karabiner', 'config/ghostty', 'config/herdr/config.toml',
    'config/agents/AGENTS.md', 'config/rex/init.lua', 'config/skhd/skhdrc', 'config/llama/models.ini']))
    : `not-in-source/${tc.draw(identifier)}`;
  const expected = checkout === null ? resolve('..', path) : { target: `${checkout}/${path}` };
  assert.deepEqual(evaluate('live', { checkout, path }), { success: existing, value: existing && expected });
});

property('skill-directory-links', tc => {
  const platform = tc.draw(system);
  const names = tc.draw(g.arrays(identifier));
  const bundle = `/nix/store/${tc.draw(identifier)}-${platform}-skills`;
  const links = evaluate('skills', { system: platform, names, bundle });
  assert.deepEqual(links, Object.fromEntries(names.map(name => [`.claude/skills/${name}`, { source: `${bundle}/${name}` }])));
});

property('agent-log-set', tc => {
  const home = `/Users/${tc.draw(identifier)}`;
  const logs = `${home}/Library/Logs`;
  const stream = g.oneOf(g.sampledFrom([null, `${logs}/shared.log`, `${logs}-old/other.log`, '/tmp/other.log']),
    identifier.map(name => `${logs}/${name}.log`));
  const rows = tc.draw(g.arrays(g.record({ enable: g.booleans(),
    config: g.record({ StandardOutPath: stream, StandardErrorPath: stream }) })));
  const expected = new Set(rows.filter(row => row.enable).flatMap(row => Object.values(row.config))
    .filter(path => path?.startsWith(`${logs}/`)));
  const agents = Object.fromEntries(rows.map((row, i) => [`agent-${i}`, row]));
  const lines = evaluate('logs', { home, agents });
  assert.deepEqual(lines.split('\n').sort(), ['', ...expected].sort());
});
