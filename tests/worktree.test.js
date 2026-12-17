import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generators as g } from '@hegeldev/hegel';
import { identifier, property } from './property.js';

const script = readFileSync(new URL('../config/herdr/fresh-worktree.sh', import.meta.url), 'utf8');

function fixture(tc, check) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'fresh-')));
  const repo = join(home, 'repo');
  const remote = join(home, 'remote');
  const path = join(home, `new ${tc.draw(identifier)}`);
  const env = {
    HOME: home, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Fixture', GIT_AUTHOR_EMAIL: 'fixture@example.org',
    GIT_COMMITTER_NAME: 'Fixture', GIT_COMMITTER_EMAIL: 'fixture@example.org', OPEN_STATUS: '0',
  };
  const git = (cwd, ...args) => {
    const r = spawnSync('git', args, { cwd, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const run = (branch, target = path) => spawnSync('bash', ['-c',
    `herdr() { printf '%s\\0' "$@" > "$HOME/open"; return "$OPEN_STATUS"; }\n${script}`,
    'fresh-worktree', branch, target], { cwd: repo, env, encoding: 'utf8' });
  try {
    git(home, 'init', '-b', 'main', remote);
    git(remote, 'commit', '--allow-empty', '-m', 'old');
    git(home, 'clone', remote, repo);
    git(remote, 'commit', '--allow-empty', '-m', 'fresh');
    check({ git, run, home, repo, remote, path, env });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

property('fresh-main', tc => fixture(tc, ({ git, run, home, repo, remote, path, env }) => {
  const branch = `topic/${tc.draw(identifier)}`;
  const old = git(repo, 'rev-parse', 'HEAD');
  const fresh = git(remote, 'rev-parse', 'HEAD');
  assert.notEqual(old, fresh);
  git(repo, 'branch', 'other');
  git(repo, 'symbolic-ref', 'refs/remotes/origin/main', 'refs/heads/other');
  const sentinel = join(repo, '.git/FETCH_HEAD');
  writeFileSync(sentinel, 'keep');
  if (tc.draw(g.booleans())) env.OPEN_STATUS = '1';
  const target = tc.draw(g.booleans()) ? path : `..${path.slice(home.length)}`;
  const r = run(branch, target);
  assert.equal(r.status, Number(env.OPEN_STATUS), r.stderr);
  assert.equal(git(path, 'rev-parse', 'HEAD'), fresh);
  assert.equal(git(path, 'branch', '--show-current'), branch);
  assert.equal(git(repo, 'rev-parse', 'other'), old);
  assert.equal(readFileSync(sentinel, 'utf8'), 'keep');
  assert.equal(readFileSync(join(home, 'open'), 'utf8'), ['worktree', 'open', '--cwd', repo, '--path',
    target.startsWith('/') ? target : `${repo}/${target}`, ''].join('\0'));
}));

property('refuse-stale-or-occupied', tc => fixture(tc, ({ git, run, home, repo, path }) => {
  const fault = tc.draw(g.sampledFrom(['offline', 'branch', 'directory', 'invalid']));
  const branch = `topic/${tc.draw(identifier)}`;
  if (fault === 'offline') git(repo, 'remote', 'set-url', 'origin', join(home, 'missing'));
  if (fault === 'branch') git(repo, 'branch', branch);
  if (fault === 'directory') mkdirSync(path);
  const refs = git(repo, 'show-ref');
  const trees = git(repo, 'worktree', 'list', '--porcelain');
  const result = run(fault === 'invalid' ? `-${branch}` : branch);
  assert.ok(result.status > 0, result.stderr);
  assert.equal(git(repo, 'show-ref'), refs);
  assert.equal(git(repo, 'worktree', 'list', '--porcelain'), trees);
  assert.throws(() => readFileSync(join(home, 'open')), { code: 'ENOENT' });
}));
