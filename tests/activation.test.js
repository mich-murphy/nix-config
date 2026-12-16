import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { after, before } from 'node:test';
import { generators as g } from '@hegeldev/hegel';
import { identifier, property } from './property.js';

const root = mkdtempSync('/tmp/hm-replay-');
const home = `${root}/home`;
const skills = `${home}/.claude/skills`;
const state = `${home}/.local/state`;
const profile = `${state}/nix/profiles/home`;
const socket = '/nix/var/nix/daemon-socket/socket';
const generations = {};
const read = path => readFileSync(path, 'utf8');

after(() => rmSync(root, { recursive: true, force: true }));
before(() => {
  assert.ok(existsSync(socket), 'These tests require a local multi-user Nix daemon');
  const built = JSON.parse(execFileSync('nix', ['build', '--offline', '--impure', '--no-link',
    '--json', '-f', 'activation.nix', '--arg', 'inputs', '(builtins.getFlake (toString ../.)).inputs',
    '--argstr', 'home', home, 'previous', 'next'],
  { stdio: ['ignore', 'pipe', 'pipe'] }));
  for (const { outputs: { out } } of built) {
    const revision = read(`${out}/home-files/.local/state/nix-config/revision`).trim();
    generations[revision] = out;
  }
  assert.deepEqual(Object.keys(generations).sort(), ['next', 'previous']);
});

function activate(revision, { interrupt, timeout, saveAt, path } = {}) {
  const dir = generations[revision];
  const result = spawnSync(`${dir}/activate-rs`, ['activate', dir, '--profile-path', profile,
    '--temp-path', root, '--auto-rollback', '--confirm-timeout', '0',
    ...(timeout ? ['--magic-rollback'] : [])], {
    cwd: home, encoding: 'utf8',
    env: {
      HOME: home, USER: 'hm-test', PATH: process.env.PATH, TMPDIR: root,
      NIX_STATE_DIR: `${home}/nix-state`, NIX_REMOTE: `unix://${socket}`, XDG_STATE_HOME: state,
      INTERRUPT: interrupt ? revision : '', SAVE_AT: saveAt ?? '', SAVE_PATH: path ?? '',
    },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  const log = result.stdout + result.stderr;
  if (interrupt || timeout || saveAt === 'before' || (saveAt && result.status !== 0)) {
    assert.notEqual(result.status, 0, log);
    assert.match(log, interrupt ? /interrupted .* after linkGeneration/
      : timeout ? /Timeout elapsed for confirmation/ : /changed during activation/);
    assert.match(log, /Attempting to re-activate the last generation/);
  } else assert.equal(result.status, 0, log);
  return result.status;
}

function checkActive(revision) {
  assert.equal(realpathSync(profile), generations[revision]);
  assert.equal(read(`${state}/nix-config/revision`), `${revision}\n`);
  const pi = JSON.parse(read(`${home}/.pi/agent/settings.json`));
  assert.equal(pi.theme, revision);
  assert.equal(pi.quietStartup, true);
  assert.equal(realpathSync(`${state}/home-manager/gcroots/current-home/activate`),
    realpathSync(`${generations[revision]}/activate`));
}

function checkSkills(revision, custom) {
  const names = ['hegel', revision === 'previous' ? 'evidence' : 'hegel-review'];
  assert.deepEqual(readdirSync(skills).sort(), [...names, custom].sort());
  assert.equal(read(`${skills}/${custom}/SKILL.md`), custom);
  for (const name of names) {
    assert.ok(lstatSync(`${skills}/${name}`).isSymbolicLink());
    assert.equal(read(`${skills}/${name}/SKILL.md`), `${revision}/${name}`);
  }
}

function transition(name, check) {
  property(name, tc => {
    rmSync(home, { recursive: true, force: true });
    mkdirSync(`${state}/nix/profiles`, { recursive: true });
    const custom = `local-${tc.draw(identifier)}`;
    mkdirSync(`${skills}/${custom}`, { recursive: true });
    writeFileSync(`${skills}/${custom}/SKILL.md`, custom);
    const [from, to] = tc.draw(g.booleans()) ? ['next', 'previous'] : ['previous', 'next'];
    activate(from);
    checkActive(from);
    checkSkills(from, custom);
    check({ tc, from, to, custom });
  }, 6);
}

transition('skill-upgrade', ({ to, custom }) => {
  activate(to);
  checkActive(to);
  checkSkills(to, custom);
});

transition('activation-retry', ({ from, to, custom }) => {
  activate(to, { interrupt: true });
  checkActive(from);
  activate(to);
  checkActive(to);
  checkSkills(to, custom);
});

transition('rollback-links', ({ from, to, custom }) => {
  activate(to, { interrupt: true });
  checkActive(from);
  checkSkills(from, custom);
});

transition('rollback-profile', ({ from, to }) => {
  activate(to, { interrupt: true });
  checkActive(from);
  assert.equal(realpathSync(`${profile}-manager/activate`), realpathSync(`${profile}/activate`));
});

transition('confirmation-timeout', ({ from, to, custom }) => {
  const path = `${home}/.pi/agent/settings.json`;
  writeFileSync(path, JSON.stringify({ ...JSON.parse(read(path)), app: custom }));
  activate(to, { timeout: true });
  checkActive(from);
  assert.equal(JSON.parse(read(path)).app, custom);
  checkSkills(from, custom);
  assert.equal(realpathSync(`${profile}-manager/activate`), realpathSync(`${profile}/activate`));
});

const settings = ['.pi/agent/settings.json', '.claude/settings.json', '.codex/config.toml'];
transition('activation-idempotence', ({ tc, from, custom }) => {
  const path = `${home}/${settings[0]}`;
  const app = tc.draw(g.text());
  writeFileSync(path, JSON.stringify({ app, quietStartup: false }));
  activate(from);
  const snapshot = () => settings.map(file => read(`${home}/${file}`));
  const once = snapshot();
  assert.deepEqual(JSON.parse(once[0]), { app, quietStartup: true, theme: from });
  activate(from);
  checkActive(from);
  checkSkills(from, custom);
  assert.deepEqual(snapshot(), once);
});

if (process.platform === 'darwin' && process.arch === 'arm64') {
  transition('integration-coexistence', ({ tc, to }) => {
    const { herdr, moshi } = JSON.parse(execFileSync('nix', [
      'eval', '--offline', '--json', '--impure', '--expr', `
        let pkgs = (builtins.getFlake (toString ../.)).darwinConfigurations.mut1ny.pkgs;
        in { herdr = pkgs.lib.getExe pkgs.herdr; moshi = pkgs.lib.getExe pkgs.moshi-hook; }
      `,
    ]));
    const dir = realpathSync(home);
    const policy = `(version 1)(allow default)(deny network*)(deny file-read* (subpath "/Users"))
      (deny file-write*)(allow file-write* (subpath "${dir}"))`;
    const run = (...args) => execFileSync('/usr/bin/sandbox-exec', ['-p', policy, ...args], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
      env: { USER: 'hm-test', HOME: dir, TMPDIR: dir, PATH: '/usr/bin:/bin', MOSHI_HOOK_SKIP_FIRST_RUN: '1' },
    });
    const hook = `${dir}/Applications/Home Manager Apps/MoshiHook.app/Contents/MacOS/moshi-hook`;
    mkdirSync(dirname(hook), { recursive: true });
    symlinkSync(moshi, hook);
    const names = ['claude', 'codex', 'pi'];
    const installs = [
      () => names.forEach(name => run(herdr, 'integration', 'install', name)),
      () => run(hook, 'install', '--target', names.join(',')),
    ];
    if (tc.draw(g.booleans())) installs.reverse();
    for (const install of installs) install();
    function verify() {
      const report = run(herdr, 'integration', 'status');
      const { hooks } = JSON.parse(run(hook, 'status', '--json'));
      for (const name of names) {
        assert.match(report, new RegExp(`^${name}: current `, 'm'));
        assert.deepEqual(hooks.filter(row => row.target === name).map(row => row.status), ['current']);
      }
    }
    verify();
    activate(to);
    checkActive(to);
    verify();
    const replay = execFileSync('nix', ['build', '--offline', '--impure', '--no-link', '--print-out-paths',
      '-f', 'integrations.nix', '--arg', 'inputs', '(builtins.getFlake (toString ../.)).inputs',
      '--argstr', 'input', JSON.stringify({ coexistence: true, darwin: true, antigravity: false,
        home: dir, root: dirname(dirname(herdr)) })], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    run(replay.trim());
    verify();
  });
}

for (const when of ['before', 'after']) {
  transition(`settings-save-${when}-compare`, ({ tc, from, to }) => {
    const path = tc.draw(g.sampledFrom(settings));
    const token = tc.draw(identifier);
    const toml = path.endsWith('.toml');
    writeFileSync(`${home}/app-save`, toml ? `app = "${token}"\nkeep = true\n` : JSON.stringify({ app: token, keep: true }));
    const mode = tc.draw(g.sampledFrom([0o600, 0o644]));
    chmodSync(`${home}/app-save`, mode);
    const code = activate(to, { saveAt: when, path });
    assert.ok(!existsSync(`${home}/app-save`), 'The save did not run');
    const current = read(`${home}/${path}`);
    const value = toml ? current.match(/^app = "([^"]+)"$/m)?.[1] : JSON.parse(current).app;
    assert.equal(value, token, `${path} lost the mode ${mode.toString(8)} save (activation exit ${code})`);
    assert.equal(toml ? /^keep = true$/m.test(current) : JSON.parse(current).keep, true);
    assert.equal(statSync(`${home}/${path}`).mode & 0o777, mode);
    checkActive(code === 0 ? to : from);
  });
}
