# Local configuration tests

These tests check activation, rollback, module policies, CI scripts and [patch properties](patches.md). They don't activate either host.

## Before you begin

You need the following:

- Node.js 24, npm, Bash, and multi-user Nix with flakes turned on.
- A checkout with the locked inputs and native build dependencies available locally, because the tests run `nix build --offline`.
- For the Apple Silicon coexistence test, the pinned Herdr and Moshi executables in the store, and `/usr/bin/sandbox-exec`.

## Run the tests

To install the dependencies and run every test, run the following commands:

```sh
cd tests
npm ci --ignore-scripts
npm test
```

To run a single property, or to increase the [Hegel](https://hegel.dev/typescript) budget, run one of the following commands:

```sh
node --test --test-name-pattern='^rollback-links$' activation.test.js
node --test --test-name-pattern='^settings-save-' activation.test.js
CASES=1000 node --test ci.test.js
```

Expect a nonzero exit from `settings-save-after-compare`: concurrent saves can still be lost for Claude Code and Pi. Fixed findings remain as regression tests. On macOS, the [border pixel checks](patches.md#jankyborders) require Xcode and the pinned JankyBorders source in the store. The CI `check` job runs only `ci.test.js`. The flake checks run the overlay guards and package checks, not the Node suite.

Hegel uses the deterministic CI profile without a local example database. The default budget is 100 cases, or six for transitions that launch multiple real activations. `CASES` overrides both. Shrinking can take minutes, especially when each observation requires another Nix process.

## Test activation and recovery

[activation.test.js](activation.test.js) builds [a legacy generation and two driver 1 generations](activation.nix) with different skill bundles, revisions, and Pi themes. Each example starts with a fresh temporary home, state directory, and profiles. The local Nix daemon supplies the store. The fixture disables package installation, launch agents, app copying, and user services. It invokes deploy-rs locally, not through SSH.

The following table lists what each test checks:

| Tests | Observable contract |
| --- | --- |
| `skill-upgrade`, `activation-idempotence` | Change the managed skill set without losing a user directory. Reapplying a generation preserves settings and links. |
| `rollback-links`, `rollback-profile`, `manual-rollback` | After post-link failure or manual rollback, the deploy profile, revision, current-home marker, and skill links agree without a second profile. |
| `legacy-selector-guard`, `legacy-profile-handoff`, `legacy-profile-rollback` | Refuse an existing selector, retain generation history, follow the [manual handoff](../docs/deploy.md#hand-off-an-existing-dev-01-profile) and retry after the legacy wrapper recreates its selector. |
| `settings-merge` | Switch and switch back. Check that Home Manager reapplies declared values and retains formerly declared keys, Pi packages and app edits made between switches. |
| `codex-settings-ownership` | Home Manager neither creates the TOML file nor replaces a writable one with conflicting user settings. |
| `activation-retry`, `confirmation-timeout` | Retry after an interrupted switch. Separately withhold confirmation after a completed switch and check rollback with a zero-second deadline. |
| `settings-save-before-compare`, `settings-save-after-compare` | Insert an atomic application save on either side of the real file comparison. For Codex, use Pi's comparison as a timing point because there is no Codex merge. Preserve application data and permissions on success or conflict. |
| `integration-coexistence` | On Apple Silicon, install Herdr and Moshi in either order and check both tools' status for Pi, Claude, and Codex before and after a switch and the generated integration actions. The tools run with network access denied and writes restricted to the fixture. |

[integrations.test.js](integrations.test.js) separately evaluates the Linux and Darwin activation branches. Recording command doubles exercise ordering, failed installs, retries, current and incomplete reports, disabled Annotate plugins, and the Linux executable copy. These are orchestration checks, not proof that an actual daemon served a request.

## Test module policies

[modules.test.js](modules.test.js) evaluates the actual Nix module functions with generated configuration. The checks cover activation references, systemd unit families and dependency spellings, launchd executable selection, live and snapshot sources, and the log paths added to Mole's whitelist. They don't start units or run the cleaner.

## Test the CI scripts

[ci.test.js](ci.test.js) runs the actual Bash scripts in temporary directories. [commands.sh](commands.sh) records subprocess arguments and substitutes command outcomes. The tests check manifest completeness, cleanup, proxy probe and stop commands, profile verification, tip selection, stale skips, retries, and deploy outcomes. The workflow check reads the YAML and models GitHub's default success condition. No real proxy, signal, upload, signing, or deployment is involved.
