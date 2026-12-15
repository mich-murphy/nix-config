# Run the configuration properties

From the repository root, use Node.js 24, npm, Bash and Nix with flakes enabled. The module tests resolve the repository’s locked nixpkgs library offline. If it isn't cached, run `nix flake archive --no-write-lock-file` first. No activation, remote host, hosted test account or real cache is needed.

```sh
cd tests
npm ci --ignore-scripts
npm test
```

The [catalog](../antithesis/scratchbook/property-catalog.md) slugs are Node test names. Run one property, or increase the per-property Hegel budget from its default of 100:

```sh
node --test --test-name-pattern='^unit-whitespace$' modules.test.js
CASES=1000 npm test
```

A nonzero result is expected on the cataloged revision. Shrinking a counterexample can take several minutes because each Nix observation starts a new evaluator. [Fault reports](../faults/) contain standalone reproductions. No failing property is skipped or inverted. The [Hegel](https://hegel.dev/typescript) CI profile uses deterministic generation without a local example database. A budget is not a count of cases executed: finite domains can exhaust and failures trigger shrinking.

## What runs

- `modules.test.js` passes JSON to `modules.nix`. Nix imports the actual module functions; only the selected output is forced. The fixtures record symlink targets and the contribution passed to the Mole derivation, not final installed files. Separate reproductions use the locked host module graphs.
- `ci.test.js` starts the actual scripts with an isolated environment and a new temporary root per example. `commands.sh` is loaded through Bash’s `BASH_ENV`. It records calls and substitutes command responses, without deploying, signing, uploading, signaling a process or starting a proxy. Real file redirections, symlinks and cleanup traps still run. A retry reuses the same revision with or without the old link. The workflow test reads the YAML step order and models GitHub’s default success condition; it does not run Actions.

The tests cover repository decisions, not upstream behavior. See [evaluation](../antithesis/scratchbook/evaluation/synthesis.md) for remaining gaps. They are independent of the existing flake checks.
