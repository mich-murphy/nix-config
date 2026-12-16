# Local configuration tests

Use Node.js 24, npm, Bash and multi-user Nix with flakes enabled. Run from a checkout with the locked inputs and native build dependencies available locally. The tests build small fixtures with `nix build --offline`; they do not activate either host. The Apple Silicon coexistence test also needs the pinned Herdr and Moshi executables in the store and `/usr/bin/sandbox-exec`.

```sh
cd tests
npm ci --ignore-scripts
npm test
```

Run a single property or increase the [Hegel](https://hegel.dev/typescript) budget:

```sh
node --test --test-name-pattern='^rollback-links$' activation.test.js
CASES=1000 node --test ci.test.js
```

The suite still reports [rollback links](../faults/rollback-links.md), [profile disagreement](../faults/rollback-profile.md), [concurrent saves](../faults/settings-save-after-compare.md) and [incomplete Moshi status](../faults/integrations-moshi-omitted-target.md) (both platforms). Fixed findings remain as regression tests. Existing flake checks do not run this suite.

Hegel uses the deterministic CI profile without a local example database. The default budget is 100 cases, or six for transitions that launch multiple real activations. `CASES` overrides both. Shrinking can take minutes, especially when each observation requires another Nix process.

## Activation and recovery

[activation.test.js](activation.test.js) builds [two generations](activation.nix) with different skill bundles, revisions and Pi themes. Each example starts with a fresh temporary home, state directory and profiles. The local Nix daemon supplies the store. The fixture disables package installation, launch agents, app copying and user services. It invokes deploy-rs locally, not through SSH.

| Tests | Observable contract |
| --- | --- |
| `skill-upgrade`, `activation-idempotence` | Change the managed skill set without losing a user directory. Reapplying a generation preserves settings and links. |
| `rollback-links`, `rollback-profile` | After a failure between linking and completion, both profiles, the revision, current-home marker and skill links should agree. |
| `activation-retry`, `confirmation-timeout` | Retry after an interrupted switch. Separately withhold confirmation after a completed switch and check rollback with a zero-second deadline. |
| `settings-save-before-compare`, `settings-save-after-compare` | Insert an atomic application save on either side of the real file comparison. Preserve application data and permissions on success or conflict. |
| `integration-coexistence` | On Apple Silicon, install Herdr and Moshi in either order and check both tools’ status for Pi, Claude and Codex before and after a switch and the generated integration actions. The tools run with network access denied and writes restricted to the fixture. |

[integrations.test.js](integrations.test.js) separately evaluates the Linux and Darwin activation branches. Recording command doubles exercise ordering, failed installs, retries, current and incomplete reports, disabled Annotate plugins and the Linux executable copy. These are orchestration checks, not proof that an actual daemon served a request.

## Module policies

[modules.test.js](modules.test.js) evaluates the actual Nix module functions with generated configuration. The checks cover activation references, systemd unit families and dependency spellings, launchd executable selection, live versus snapshot sources, Claude skill directory links and the log paths contributed to Mole’s whitelist. They do not start units or run the cleaner.

## CI scripts

[ci.test.js](ci.test.js) runs the actual Bash scripts in temporary directories. [commands.sh](commands.sh) records subprocess arguments and substitutes command outcomes. The tests check manifest completeness, cleanup, proxy probe and stop commands, profile verification, tip selection, stale skips, retry and deploy outcomes. The workflow check reads the YAML and models GitHub’s default success condition. No real proxy, signal, upload, signing or deployment is involved.
