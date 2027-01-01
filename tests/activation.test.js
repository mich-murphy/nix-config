import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync,
  readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { after, before } from 'node:test';
import { generators as g } from '@hegeldev/hegel';
import { identifier, property } from './property.js';

const root = mkdtempSync('/tmp/hm-replay-');
const home = `${root}/home`;
const skills = `${home}/.claude/skills`;
const state = `${home}/.local/state`;
const profile = `${state}/nix/profiles/home`;
const shadow = `${profile}-manager`;
const socket = '/nix/var/nix/daemon-socket/socket';
const generations = {};
const read = path => readFileSync(path, 'utf8');

after(() => rmSync(root, { recursive: true, force: true }));
before(() => {
  assert.ok(existsSync(socket), 'These tests require a local multi-user Nix daemon');
  const built = JSON.parse(execFileSync('nix', ['build', '--offline', '--impure', '--no-link',
    '--json', '-f', 'activation.nix', '--arg', 'inputs', '(builtins.getFlake (toString ../.)).inputs',
    '--argstr', 'home', home, 'legacy', 'previous', 'next'],
  { stdio: ['ignore', 'pipe', 'pipe'] }));
  for (const { outputs: { out } } of built) {
    const revision = read(`${out}/home-files/.local/state/nix-config/revision`).trim();
    generations[revision] = out;
  }
  assert.deepEqual(Object.keys(generations).sort(), ['legacy', 'next', 'previous']);
});

function environment() {
  return {
    HOME: home, USER: 'hm-test', PATH: process.env.PATH, TMPDIR: root,
    NIX_STATE_DIR: `${home}/nix-state`, NIX_REMOTE: `unix://${socket}`, XDG_STATE_HOME: state,
  };
}

function activate(revision, { interrupt, timeout, saveAt, path, legacyConflict } = {}) {
  const dir = generations[revision];
  const result = spawnSync(`${dir}/activate-rs`, ['activate', dir, '--profile-path', profile,
    '--temp-path', root, '--auto-rollback', '--confirm-timeout', '0',
    ...(timeout ? ['--magic-rollback'] : [])], {
    cwd: home, encoding: 'utf8',
    env: {
      ...environment(),
      INTERRUPT: interrupt ? revision : '', SAVE_AT: saveAt ?? '', SAVE_PATH: path ?? '',
    },
  });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  const log = result.stdout + result.stderr;
  const merge = saveAt && path !== '.codex/config.toml';
  if (legacyConflict || interrupt || timeout || (merge && (saveAt === 'before' || result.status !== 0))) {
    assert.notEqual(result.status, 0, log);
    assert.match(log, legacyConflict ? /Audit and retire .*home-manager/ : interrupt ? /interrupted .* after linkGeneration/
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
  const names = ['hegel', revision === 'next' ? 'hegel-review' : 'evidence'];
  assert.deepEqual(readdirSync(skills).sort(), [...names, custom].sort());
  assert.equal(read(`${skills}/${custom}/SKILL.md`), custom);
  for (const name of names) {
    assert.ok(lstatSync(`${skills}/${name}`).isSymbolicLink());
    assert.equal(read(`${skills}/${name}/SKILL.md`), `${revision}/${name}`);
  }
}

function transition(name, check, legacy = false) {
  property(name, tc => {
    rmSync(home, { recursive: true, force: true });
    mkdirSync(`${state}/nix/profiles`, { recursive: true });
    const custom = `local-${tc.draw(identifier)}`;
    mkdirSync(`${skills}/${custom}`, { recursive: true });
    writeFileSync(`${skills}/${custom}/SKILL.md`, custom);
    const to = tc.draw(g.booleans()) ? 'next' : 'previous';
    const from = legacy ? 'legacy' : to === 'next' ? 'previous' : 'next';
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
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
  activate(to, { interrupt: true });
  checkActive(from);
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
});

transition('manual-rollback', ({ from, to, custom }) => {
  activate(to);
  checkActive(to);
  const options = { cwd: home, env: { ...environment(), PROFILE: profile }, stdio: 'pipe' };
  execFileSync('nix-env', ['-p', profile, '--rollback'], options);
  execFileSync(`${profile}/deploy-rs-activate`, [], options);
  checkActive(from);
  checkSkills(from, custom);
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
});

transition('legacy-profile-handoff', ({ from, to, custom }) => {
  const original = realpathSync(shadow);
  assert.equal(realpathSync(`${shadow}/activate`), realpathSync(`${profile}/activate`));
  activate(to, { legacyConflict: true });
  checkActive(from);
  checkSkills(from, custom);
  assert.equal(realpathSync(shadow), original);
  renameSync(shadow, `${shadow}.retired`);
  activate(to);
  checkActive(to);
  checkSkills(to, custom);
  assert.equal(realpathSync(`${shadow}.retired`), original);
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
}, true);

transition('legacy-profile-rollback', ({ tc, from, to, custom }) => {
  const original = realpathSync(shadow);
  renameSync(shadow, `${shadow}.retired`);
  activate(to, tc.draw(g.booleans()) ? { interrupt: true } : { timeout: true });
  checkActive(from);
  checkSkills(from, custom);
  assert.equal(realpathSync(`${shadow}.retired`), original);
  assert.equal(realpathSync(shadow), original);
  renameSync(shadow, `${shadow}.retry`);
  activate(to);
  checkActive(to);
  checkSkills(to, custom);
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
}, true);

transition('legacy-selector-guard', ({ tc, from, to, custom }) => {
  const profiles = tc.draw(g.sampledFrom([`${state}/nix/profiles`, `${state}/home-manager/profiles`,
    `${home}/nix-state/profiles/per-user/hm-test`]));
  mkdirSync(profiles, { recursive: true });
  const selector = `${profiles}/home-manager`;
  const target = tc.draw(g.booleans()) ? generations[from] : 'dangling';
  symlinkSync(target, selector);
  const result = spawnSync(`${generations[to]}/deploy-rs-activate`, [], {
    cwd: home, encoding: 'utf8',
    env: { ...environment(), PROFILE: generations[to] },
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stderr);
  assert.ok(result.stderr.includes(`Audit and retire ${selector}`), result.stderr);
  assert.equal(readlinkSync(selector), target);
  checkActive(from);
  checkSkills(from, custom);
});

transition('confirmation-timeout', ({ from, to, custom }) => {
  const path = `${home}/.pi/agent/settings.json`;
  writeFileSync(path, JSON.stringify({ ...JSON.parse(read(path)), app: custom }));
  activate(to, { timeout: true });
  checkActive(from);
  assert.equal(JSON.parse(read(path)).app, custom);
  checkSkills(from, custom);
  assert.equal(lstatSync(shadow, { throwIfNoEntry: false }), undefined);
});

const settings = ['.pi/agent/settings.json', '.claude/settings.json', '.codex/config.toml'];
transition('codex-settings-ownership', ({ tc, to }) => {
  const file = `${home}/.codex/config.toml`;
  assert.ok(!existsSync(file));
  const contents = `check_for_update_on_startup = true\n# ${tc.draw(identifier)}\n`;
  writeFileSync(file, contents, { mode: 0o600 });
  const before = statSync(file);
  activate(to);
  checkActive(to);
  assert.equal(read(file), contents);
  assert.equal(statSync(file).ino, before.ino);
  assert.equal(statSync(file).mode, before.mode);
});

transition('settings-merge', ({ tc, from, to, custom }) => {
  const [pi, claude] = settings.map(file => `${home}/${file}`);
  const edited = tc.draw(g.booleans());
  const save = value => {
    const app = JSON.parse(read(pi));
    app.compaction.modelOverrides[custom] = { reserveTokens: value };
    if (edited) app.compaction.modelOverrides[from].reserveTokens = 3;
    app.packages.push(`npm:${custom}`);
    writeFileSync(pi, JSON.stringify(app));
    const other = JSON.parse(read(claude));
    other.env[custom] = `app-${value}`;
    writeFileSync(claude, JSON.stringify(other));
  };
  const check = (now, value) => {
    checkActive(now);
    const { compaction, packages } = JSON.parse(read(pi));
    assert.deepEqual(compaction.modelOverrides, {
      [from]: { reserveTokens: edited && now === to ? 3 : 1 },
      [to]: { reserveTokens: 1 },
      [custom]: { reserveTokens: value },
    });
    assert.deepEqual(packages, [`npm:${from}`, `npm:${custom}`, `npm:${to}`]);
    assert.deepEqual(JSON.parse(read(claude)).env, {
      [from]: 'nix', [to]: 'nix', [custom]: `app-${value}`,
    });
  };
  save(2);
  activate(to);
  check(to, 2);
  save(4);
  activate(from);
  check(from, 4);
});

transition('activation-idempotence', ({ tc, from, custom }) => {
  const path = `${home}/${settings[0]}`;
  const app = tc.draw(g.text());
  writeFileSync(path, JSON.stringify({ app, quietStartup: false }));
  activate(from);
  const snapshot = () => settings.map(file => existsSync(`${home}/${file}`) ? read(`${home}/${file}`) : null);
  const once = snapshot();
  assert.deepEqual(JSON.parse(once[0]), { app, quietStartup: true, theme: from,
    compaction: { modelOverrides: { [from]: { reserveTokens: 1 } } }, packages: [`npm:${from}`] });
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
  transition(`settings-save-${when}-compare`, ({ tc, from, to, custom }) => {
    const path = tc.draw(g.sampledFrom(settings));
    const token = tc.draw(identifier);
    const toml = path.endsWith('.toml');
    writeFileSync(`${home}/app-save`, toml ? `app = "${token}"\nkeep = true\n` : JSON.stringify({ app: token, keep: true }));
    const mode = tc.draw(g.sampledFrom([0o600, 0o644]));
    if (toml) assert.ok(!existsSync(`${home}/${path}`));
    chmodSync(`${home}/app-save`, mode);
    const code = activate(to, { saveAt: when, path });
    assert.ok(!existsSync(`${home}/app-save`), 'The save did not run');
    const current = read(`${home}/${path}`);
    const value = toml ? current.match(/^app = "([^"]+)"$/m)?.[1] : JSON.parse(current).app;
    assert.equal(value, token, `${path} lost the mode ${mode.toString(8)} save (activation exit ${code})`);
    assert.equal(toml ? /^keep = true$/m.test(current) : JSON.parse(current).keep, true);
    assert.equal(statSync(`${home}/${path}`).mode & 0o777, mode);
    checkActive(code === 0 ? to : from);
    checkSkills(code === 0 ? to : from, custom);
  });
}
