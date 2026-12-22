import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync,
  rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { generators as g } from '@hegeldev/hegel';
import { parse } from 'yaml';
import { identifier, property, system } from './property.js';

const deploy = 'deploy-dev-01';
const attr = '.#deploy.nodes.dev-01.profiles.home.path';
const cache = 'http://cache.invalid';
const ref = ['git', 'ls-remote', '--exit-code', 'https://github.com/example/config', 'refs/heads/main'];
const sha = g.text({ alphabet: '0123456789abcdef', minSize: 40, maxSize: 40 });
const storePath = identifier.map(name => `/nix/store/${'0'.repeat(32)}-${name}`);
const error = g.integers({ minValue: 1, maxValue: 255 });
const status = g.oneOf(g.sampledFrom([0]), error);

function runner(tc, check, spaces = false) {
  const root = mkdtempSync(resolve(tmpdir(), spaces ? 'ci test-' : 'ci-'));
  try {
    const revision = tc.draw(sha);
    const profile = tc.draw(storePath);
    const link = `${root}/dev-01-profile`;
    const paths = `${root}/paths`;
    function run(script, args, overrides = {}) {
      writeFileSync(`${root}/calls`, '');
      const result = spawnSync('bash', [`../.github/${script}.sh`, ...args], {
        encoding: 'utf8',
        env: {
          PATH: '/usr/bin:/bin', BASH_ENV: resolve('commands.sh'), RUNNER_TEMP: root,
          GITHUB_SHA: revision, GITHUB_REPOSITORY: 'example/config', PROFILE: profile,
          TIP: revision, FAIL: '', CODE: '1', ...overrides,
        },
      });
      if (result.error) throw result.error;
      assert.equal(result.signal, null);
      const calls = readFileSync(`${root}/calls`, 'utf8').split('\n').slice(0, -1)
        .map(line => line.split('\0').slice(0, -1));
      return { calls, code: result.status, output: result.stdout, stderr: result.stderr };
    }
    check({ root, link, paths, revision, profile, run });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

property('build-manifest', tc => runner(tc, ({ paths, run }) => {
  const platform = tc.draw(system);
  const names = [...tc.draw(g.sets(identifier, { minSize: 1 }))].sort();
  const fail = tc.draw(g.sampledFrom(['', 'eval', 'build']));
  const outputs = tc.draw(g.arrays(storePath)).map(path => `${path}\n`).join('');
  const { code, calls } = run('push-cache', ['build', platform, paths], {
    CHECKS: names.join(' '), OUTPUT: outputs, FAIL: fail, CODE: tc.draw(error),
  });
  assert.equal(code === 0, !fail && outputs !== '');
  assert.deepEqual(calls[0], ['eval', '--raw', `.#checks.${platform}`, '--apply',
    'c: builtins.concatStringsSep " " (builtins.attrNames c)']);
  assert.deepEqual(calls.slice(1), fail === 'eval' ? [] : [[
    'build', '--no-link', '--print-out-paths', '--print-build-logs',
    ...names.map(name => `.#checks.${platform}.${name}`),
  ]]);
  if (!code) assert.equal(readFileSync(paths, 'utf8'), outputs);
}));

property('copy-manifest', tc => runner(tc, ({ paths, run }) => {
  const roots = tc.draw(g.arrays(storePath));
  for (const ending of roots.length ? ['\n', '', '\n\0'] : ['']) {
    writeFileSync(paths, roots.join('\n') + ending);
    const { calls, code } = run('push-cache', ['push', cache, paths], { NIX_CACHE_SIGNING_KEY: 'fixture' });
    const complete = roots.length > 0 && ending === '\n';
    assert.deepEqual(calls.map(args => args.slice(3)), complete ? [roots] : []);
    assert.equal(code === 0, complete);
  }
}));

property('copy-malformed-record', tc => runner(tc, ({ paths, run }) => {
  const bad = tc.draw(g.oneOf(g.sampledFrom(['', '--all', '\0']), identifier, storePath.map(path => `${path}\0`)));
  const roots = [...tc.draw(g.arrays(storePath)), bad, ...tc.draw(g.arrays(storePath))];
  writeFileSync(paths, roots.join('\n') + '\n');
  const { calls, code } = run('push-cache', ['push', cache, paths], { NIX_CACHE_SIGNING_KEY: 'fixture' });
  assert.notEqual(code, 0);
  assert.deepEqual(calls, []);
}));

property('copy-cleanup', tc => runner(tc, ({ root, paths, run }) => {
  const exit = tc.draw(status);
  writeFileSync(paths, `${tc.draw(storePath)}\n`);
  mkdirSync(`${root}/nix-cache-key.neighbor`);
  const { calls, code } = run('push-cache', ['push', cache, paths], {
    NIX_CACHE_SIGNING_KEY: 'fixture', FAIL: 'copy', CODE: exit,
  });
  assert.equal(code, exit);
  assert.deepEqual(calls.map(args => args.slice(0, 2)), [['copy', '--to']]);
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('nix-cache-key.')), ['nix-cache-key.neighbor']);
}));

function fetchCommands(link) {
  return [
    ['eval', '--raw', `${attr}.drvPath`],
    ['build', '--out-link', link, '--max-jobs', '0', attr],
    ['store', 'verify', '--no-contents', '--recursive', '--sigs-needed', '1', link],
  ];
}

property('fetch-stages', tc => runner(tc, ({ run, link, profile }) => {
  const expected = fetchCommands(link);
  const fail = tc.draw(g.sampledFrom(['', 'eval', 'build', 'store']));
  const { calls, code } = run(deploy, ['fetch'], { FAIL: fail, CODE: tc.draw(error) });
  assert.deepEqual(calls, fail ? expected.slice(0, expected.findIndex(([cmd]) => cmd === fail) + 1) : expected);
  assert.equal(code === 0, !fail);
  if (!code) assert.equal(readlinkSync(link), profile);
}));

property('profile-handoff', tc => runner(tc, ({ link, profile, run }) => {
  const staged = tc.draw(g.sampledFrom([null, profile, `${profile}-old`]));
  if (staged) symlinkSync(staged, link);
  const failed = tc.draw(g.booleans());
  const { calls, code } = run(deploy, ['activate'], { FAIL: failed ? 'eval' : '', CODE: tc.draw(error) });
  const admit = !failed && staged === profile;
  assert.equal(code === 0, admit);
  assert.deepEqual(calls.map(([cmd]) => cmd), admit ? ['eval', 'git', 'shell'] : ['eval']);
  assert.deepEqual(calls[0], ['eval', '--raw', attr]);
}));

property('tip-gate', tc => runner(tc, ({ revision, profile, link, run }) => {
  symlinkSync(profile, link);
  const tip = tc.draw(g.oneOf(sha, g.sampledFrom(['', revision])));
  const failed = tc.draw(g.booleans());
  const { calls, code } = run(deploy, ['activate'], { TIP: tip, FAIL: failed ? 'git' : '', CODE: tc.draw(error) });
  assert.deepEqual(calls[1], ref);
  assert.deepEqual(calls.slice(2).map(([cmd]) => cmd), !failed && tip === revision ? ['shell'] : []);
  assert.equal(code === 0, !failed && tip !== '');
}));

property('stale-skip', tc => runner(tc, ({ revision, profile, link, run }) => {
  const tip = (revision[0] === '0' ? '1' : '0') + revision.slice(1);
  symlinkSync(profile, link);
  const { calls, output, code } = run(deploy, ['activate'], { TIP: tip });
  assert.equal(code, 0);
  assert.deepEqual(calls.slice(1), [ref]);
  assert.ok(output.includes('::notice::') && output.includes(tip) && output.includes(revision));
}));

const workflow = parse(readFileSync('../.github/workflows/check.yml', 'utf8'));
const deploySteps = workflow.jobs.deploy.steps.filter(step => step.run?.includes('deploy-dev-01.sh'));

property('workflow-handoff', tc => runner(tc, ({ run, profile, link, revision }) => {
  const failure = tc.draw(g.sampledFrom(['', 'eval', 'build', 'store']));
  const tip = tc.draw(g.oneOf(sha, g.sampledFrom([revision])));
  const calls = [];
  assert.deepEqual(deploySteps.map(step => step.run), [
    '.github/deploy-dev-01.sh fetch', '.github/deploy-dev-01.sh activate',
  ]);
  for (const step of deploySteps) {
    assert.equal(step.if, undefined);
    assert.ok(!step['continue-on-error']);
    const phase = step.run.split(' ')[1];
    const result = run(deploy, [phase], { FAIL: failure, CODE: tc.draw(error), TIP: tip });
    calls.push(...result.calls.map(([name]) => name));
    if (result.code !== 0) break;
  }
  if (failure === 'store') assert.equal(readlinkSync(link), profile);
  const stages = ['eval', 'build', 'store'];
  const expected = failure ? stages.slice(0, stages.indexOf(failure) + 1)
    : [...stages, 'eval', 'git', ...(tip === revision ? ['shell'] : [])];
  assert.deepEqual(calls, expected);
}));

property('fetch-retry', tc => runner(tc, ({ run, profile, link }) => {
  const fail = tc.draw(g.sampledFrom(['eval', 'build', 'store']));
  const first = run(deploy, ['fetch'], { FAIL: fail, CODE: tc.draw(error) });
  assert.notEqual(first.code, 0);
  if (fail === 'store') assert.equal(readlinkSync(link), profile);
  if (tc.draw(g.booleans())) rmSync(link, { force: true });
  const retry = run(deploy, ['fetch']);
  assert.deepEqual(retry.calls, fetchCommands(link));
  assert.equal(retry.code, 0);
  const handoff = run(deploy, ['activate']);
  assert.equal(handoff.code, 0);
  assert.deepEqual(handoff.calls.map(([cmd]) => cmd), ['eval', 'git', 'shell']);
}));

property('deploy-outcome', tc => runner(tc, ({ run, link, profile, root }) => {
  symlinkSync(profile, link);
  const exit = tc.draw(status);
  const { calls, code, stderr } = run(deploy, ['activate'], { FAIL: 'shell', CODE: exit });
  assert.equal(code, exit, stderr);
  const config = calls[2][8];
  assert.ok(config.startsWith(`-F ${root}/dev-01-ssh.`) && config.endsWith('/config'));
  assert.deepEqual(calls.slice(2), [['shell', '--inputs-from', '.', 'nixpkgs#deploy-rs', '--command',
    'deploy', '--skip-checks', '--ssh-opts', config, '.#dev-01', '--', '--max-jobs', '0']]);
}));

property('deploy-cleanup', tc => {
  const spaces = tc.draw(g.booleans());
  runner(tc, ({ run, root, profile, link }) => {
    symlinkSync(profile, link);
    mkdirSync(`${root}/dev-01-ssh.neighbor`);
    const exit = tc.draw(status);
    const { calls, code } = run(deploy, ['activate'], { FAIL: 'shell', CODE: exit });
    assert.equal(code, spaces ? 1 : exit);
    assert.equal(calls.some(([cmd]) => cmd === 'shell'), !spaces);
    assert.deepEqual(readdirSync(root).filter(name => name.startsWith('dev-01-ssh.')), ['dev-01-ssh.neighbor']);
  }, spaces);
});

property('proxy-start', tc => runner(tc, ({ root, run }) => {
  const ready = tc.draw(g.integers({ minValue: 1, maxValue: 31 }));
  const failed = tc.draw(g.booleans());
  const start = run('nixcache', ['start'], { READY: ready, FAIL: failed ? 'build' : '' });
  assert.equal(start.code === 0, !failed && ready <= 30);
  assert.deepEqual(start.calls[0], ['build', '--no-update-lock-file', '.#nixcache',
    '--out-link', `${root}/nixcache`, '--option', 'substituters', 'https://cache.nixos.org']);
  const probes = Array(failed ? 0 : Math.min(30, ready)).fill(['probe', '-fsS', 'http://127.0.0.1:18765/nix-cache-info']);
  assert.deepEqual(start.calls.slice(1), probes);
  if (!failed) assert.match(readFileSync(`${root}/nixcache.pid`, 'utf8'), /^\d+\n$/);
}));

property('proxy-stop', tc => runner(tc, ({ root, run }) => {
  const present = tc.draw(g.booleans());
  const pid = String(tc.draw(g.integers({ minValue: 1, maxValue: 2147483647 })));
  if (present) writeFileSync(`${root}/nixcache.pid`, `${pid}\n`);
  const stop = run('nixcache', ['stop']);
  assert.equal(stop.code, 0);
  assert.deepEqual(stop.calls, present ? [['kill', '-TERM', pid]] : []);
}));
