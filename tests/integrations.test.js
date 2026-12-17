import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync,
  statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { generators as g } from '@hegeldev/hegel';
import { property } from './property.js';

const here = dirname(fileURLToPath(import.meta.url));
const targets = ['claude', 'codex', 'pi'];
const settings = ['linkGeneration', 'claudeCodeSettings', 'piCodingAgentMutableSettings'];
const repo = dirname(here);
const fixture = readFileSync(join(here, 'integrations.sh'), 'utf8');
const root = mkdtempSync('/tmp/nix-integrations-'); // Keep the Unix socket path short on Darwin.
const socket = join(root, 'ready.sock');
const server = createServer();
before(() => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(socket, resolve);
}));
after(() => {
  server.close();
  rmSync(root, { recursive: true, force: true });
});

const configurations = new Map();
function harness(platform, antigravity = false) {
  const key = `${platform}-${antigravity}`;
  if (configurations.has(key)) return configurations.get(key);
  const darwin = platform === 'darwin';
  const dir = join(root, key);
  const home = join(dir, "test home's settings");
  const bin = join(dir, 'bin');
  const annotate = join(dir, 'annotate');
  const source = join(bin, 'moshi-hook');
  const hook = join(home, darwin ? 'Applications/Home Manager Apps/MoshiHook.app/Contents/MacOS/moshi-hook'
    : '.local/libexec/moshi-hook');
  const predecessors = [...settings, 'writeBoundary', darwin ? 'setupLaunchAgents' : 'reloadSystemd'];
  const output = execFileSync('nix', ['build', '--offline', '--impure', '--no-link', '--print-out-paths',
    '-f', join(here, 'integrations.nix'), '--arg', 'inputs', '(builtins.getFlake (toString ./.)).inputs',
    '--argstr', 'input',
    JSON.stringify({ root: dir, home, darwin, antigravity, predecessors })],
  { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const actions = JSON.parse(readFileSync(output, 'utf8'));
  const { homeManager, bash, grep, coreutils, cmp } = actions;
  mkdirSync(bin, { recursive: true });
  mkdirSync(annotate);
  const double = `#!${bash}\n${fixture}`;
  for (const name of ['herdr', 'moshi-hook', 'sleep']) {
    writeFileSync(join(bin, name), double, { mode: 0o755 });
  }
  const tools = { bash, grep, cmp, mkdir: join(coreutils, 'mkdir'), install: join(coreutils, 'install'),
    stat: join(coreutils, 'stat') };
  for (const [name, exe] of Object.entries(tools)) {
    accessSync(exe);
    symlinkSync(exe, join(bin, name));
  }
  for (const surface of ['herdr', 'moshi']) {
    writeFileSync(join(dir, `${surface}.activate`), `set -euo pipefail\nsource "$HM_BASH"\nsource "$FIXTURE"\n${
      actions[surface].map(x => x.data).join('\n')}`);
  }
  const calls = join(dir, 'calls');
  const fail = join(dir, 'fail');
  const failStatus = join(dir, 'fail-status');
  const status = (name, value) => writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  function reset() {
    rmSync(home, { recursive: true, force: true });
    mkdirSync(home);
    rmSync(fail, { force: true });
    rmSync(failStatus, { force: true });
  }
  function placeHook(content = double, mode = 0o755) {
    mkdirSync(dirname(hook), { recursive: true });
    writeFileSync(hook, content, { mode });
    chmodSync(hook, mode);
  }
  function run(surface) {
    writeFileSync(calls, '');
    const { status: code, error, stderr, stdout } = spawnSync(bash, ['--noprofile', '--norc', join(dir, `${surface}.activate`)], {
      encoding: 'utf8', cwd: home, timeout: 5000,
      env: { HOME: home, PATH: bin, ROOT: dir, HM_BASH: join(homeManager, 'lib/bash/home-manager.sh'),
        FIXTURE: join(here, 'integrations.sh'), LC_ALL: 'C' },
    });
    assert.ifError(error);
    assert.equal(code, 0, stderr || stdout);
    const trace = readFileSync(calls, 'utf8').trimEnd().split('\n').map(line => line.split('\0').slice(0, -1));
    return { trace, stderr, commands: trace.filter(([kind]) => kind !== 'step') };
  }
  const h = { reset, placeHook, run, status, fail, failStatus, annotate, source, hook, home, edges: actions.edges };
  configurations.set(key, h);
  return h;
}

const readHerdr = ['herdr', 'integration', 'status'];
const readPlugin = ['herdr', 'plugin', 'list', '--json', '--plugin', 'annotate'];
const hookReports = (names, status = 'current') => names.map(target => ({ target, status }));
const readMoshi = h => ['moshi', h.hook, '', 'status', '--json'];
const installMoshi = h => ['moshi', h.hook, '1', 'install', '--target', 'claude,codex,pi'];
const herdrTargets = ['pi', 'claude', 'codex', 'antigravity-cli'];

for (const platform of ['darwin', 'linux']) {
  const darwin = platform === 'darwin';
  test(`integrations-${platform}-activation-edges`, () => {
    const { edges } = harness(platform);
    const equalSet = (actual, expected) => assert.deepEqual([...actual].sort(), [...expected].sort());
    equalSet(edges.herdrIntegrations, settings);
    equalSet(edges.herdrAnnotatePlugin, ['herdrIntegrations']);
    equalSet(edges.moshiHooks, [...settings, ...(darwin ? ['setupLaunchAgents'] : ['moshiHookCopy', 'reloadSystemd'])]);
    if (darwin) assert.equal(edges.moshiHookCopy, undefined);
    else equalSet(edges.moshiHookCopy, ['writeBoundary']);
  });

  // ea7d06b and dc639c2: only non-current selected integrations need repair.
  property(`integrations-${platform}-herdr-replay`, tc => {
    const agy = tc.draw(g.booleans());
    const states = tc.draw(g.record(Object.fromEntries(herdrTargets.map(name =>
      [name, g.sampledFrom(['current', 'stale', 'absent'])]))));
    const names = agy ? herdrTargets : herdrTargets.slice(0, 3);
    const h = harness(platform, agy);
    h.reset();
    const report = overrides => h.status('herdr-status', Object.entries({ ...states, ...overrides })
      .filter(([, state]) => state !== 'absent').map(([name, state]) => `${name}: ${state} fixture`).join('\n'));
    report({});
    h.status('plugin-status', { result: { plugins: [{ plugin_root: h.annotate }] } });
    const repair = names.filter(name => states[name] !== 'current');
    const expected = [readHerdr, ...repair.map(name => ['herdr', 'integration', 'install', name]), readPlugin];
    writeFileSync(h.fail, '');
    const failed = h.run('herdr');
    assert.deepEqual(failed.commands, expected);
    for (const name of repair) assert.ok(failed.stderr.includes(`integration install ${name} failed`), failed.stderr);
    assert.equal(existsSync(join(h.home, '.gemini/config')), agy);
    rmSync(h.fail);
    assert.deepEqual(h.run('herdr').commands, expected);
    // Supply the tool's subsequent current report, not a simulated registration database.
    report(Object.fromEntries(names.map(name => [name, 'current'])));
    assert.deepEqual(h.run('herdr').commands, [readHerdr, readPlugin]);
  });

  // 2390cb6: relink only when the root changed, preserving a disabled plugin.
  property(`integrations-${platform}-annotate-replay`, tc => {
    const enabled = tc.draw(g.sampledFrom([true, false, undefined]));
    const rootKind = tc.draw(g.sampledFrom(['current', 'old', 'absent']));
    const h = harness(platform);
    h.reset();
    h.status('herdr-status', herdrTargets.map(name => `${name}: current fixture`).join('\n'));
    const report = plugin_root => h.status('plugin-status', { result: { plugins:
      plugin_root ? [{ plugin_root, enabled }] : [] } });
    report({ current: h.annotate, old: `${h.annotate}-old` }[rootKind]);
    const unchanged = [readHerdr, readPlugin];
    if (rootKind === 'current') assert.deepEqual(h.run('herdr').commands, unchanged);
    else {
      const flag = enabled === false && rootKind !== 'absent' ? '--disabled' : '--enabled';
      const expected = [...unchanged, ['herdr', 'plugin', 'link', h.annotate, flag]];
      writeFileSync(h.fail, '');
      const failed = h.run('herdr');
      assert.deepEqual(failed.commands, expected);
      assert.match(failed.stderr, /plugin link failed/);
      rmSync(h.fail);
      assert.deepEqual(h.run('herdr').commands, expected);
      report(h.annotate);
      assert.deepEqual(h.run('herdr').commands, unchanged);
    }
  });

  // 43f4562 and 978b8c8: repair stale hooks from the stable path, not the service package.
  property(`integrations-${platform}-moshi-replay`, tc => {
    const stale = tc.draw(g.record({ claude: g.booleans(), codex: g.booleans(), pi: g.booleans() }));
    const ready = tc.draw(g.booleans());
    const unrelated = tc.draw(g.sampledFrom(['stale', 'current', 'missing']));
    const h = harness(platform);
    h.reset();
    if (darwin) h.placeHook(); // Stand-in for the bundle already placed by copyApps.
    else {
      const prior = tc.draw(g.sampledFrom(['absent', 'old', 'symlink']));
      if (prior === 'old') h.placeHook('#!/bin/false\n');
      if (prior === 'symlink') {
        mkdirSync(dirname(h.hook), { recursive: true });
        symlinkSync(h.source, h.hook);
      }
    }
    const rows = targets.map(target => ({ target, status: stale[target] ? 'stale' : 'current' }));
    const report = hooks => h.status('moshi-status', { hooks: [...hooks, { target: 'other', status: unrelated }],
      socketPath: ready ? socket : `${socket}.missing` });
    report(rows);
    const expected = [readMoshi(h)];
    const repair = Object.values(stale).some(Boolean);
    if (repair) {
      if (!ready) expected.push(...Array.from({ length: 20 }, () => ['sleep', '0.5']));
      expected.push(installMoshi(h));
    }
    writeFileSync(h.fail, '');
    const first = h.run('moshi');
    assert.deepEqual(first.commands, expected);
    assert.equal(first.stderr.includes('moshi-hook install failed'), repair, first.stderr);
    const serviceStep = first.trace.findIndex(c => c[0] === 'step' &&
      c[1] === (darwin ? 'setupLaunchAgents' : 'reloadSystemd'));
    assert.ok(serviceStep >= 0 && serviceStep < first.trace.findIndex(c => c[0] === 'moshi'));
    if (!darwin) assert.ok(lstatSync(h.hook).isFile());
    assert.equal(statSync(h.hook).mode & 0o777, 0o755);
    assert.deepEqual(readFileSync(h.hook), readFileSync(h.source));
    rmSync(h.fail);
    const installed = statSync(h.hook, { bigint: true });
    assert.deepEqual(h.run('moshi').commands, expected);
    const replayed = statSync(h.hook, { bigint: true });
    assert.equal(replayed.ino, installed.ino);
    assert.equal(replayed.mtimeNs, installed.mtimeNs);
    report(hookReports(targets));
    assert.deepEqual(h.run('moshi').commands, [readMoshi(h)]);
  });

  property(`integrations-${platform}-moshi-status`, tc => {
    const h = harness(platform);
    h.reset();
    h.placeHook();
    const failed = tc.draw(g.booleans());
    if (failed) writeFileSync(h.failStatus, '');
    const extra = tc.draw(g.arrays(g.sampledFrom([...targets, 'other'])));
    const hooks = hookReports([...targets, ...extra]);
    if (tc.draw(g.booleans())) hooks.reverse();
    h.status('moshi-status', { hooks, socketPath: socket });
    const repair = failed || extra.some(name => targets.includes(name));
    assert.deepEqual(h.run('moshi').commands, repair ? [readMoshi(h), installMoshi(h)] : [readMoshi(h)]);
  });

  test(`integrations-${platform}-moshi-omitted-target`, () => {
    const h = harness(platform);
    h.reset();
    h.placeHook();
    h.status('moshi-status', { hooks: hookReports(['claude', 'pi']), socketPath: socket });
    assert.deepEqual(h.run('moshi').commands, [readMoshi(h), installMoshi(h)]);
  });

  property(`integrations-${platform}-moshi-partial-report`, tc => {
    const h = harness(platform);
    h.reset();
    h.placeHook();
    const missing = tc.draw(g.sampledFrom(targets));
    const present = targets.filter(name => name !== missing && tc.draw(g.booleans()));
    const hooks = hookReports(tc.draw(g.arrays(g.sampledFrom([...present, 'other']))));
    h.status('moshi-status', { hooks, socketPath: socket });
    assert.deepEqual(h.run('moshi').commands, [readMoshi(h), installMoshi(h)]);
  });
}

property('integrations-linux-moshi-copy-restores-execute-mode', tc => {
  const h = harness('linux');
  h.reset();
  const mode = tc.draw(g.oneOf(g.sampledFrom([0o644, 0o755]), g.integers({ minValue: 0, maxValue: 0o777 })));
  h.placeHook(readFileSync(h.source), mode);
  h.status('moshi-status', { hooks: hookReports(targets), socketPath: socket });
  const { commands, stderr } = h.run('moshi');
  assert.deepEqual({ mode: statSync(h.hook).mode & 0o777, commands, stderr },
    { mode: 0o755, commands: [readMoshi(h)], stderr: '' });
  assert.deepEqual(readFileSync(h.hook), readFileSync(h.source));
});
