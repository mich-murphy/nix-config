# A failed upgrade leaves a skill from the rejected generation installed

**Fixed for failures after the linked generation is recorded:** [the dev-01 wrapper](../modules/home/deploy.nix) updates Home Manager’s existing GC root after linking and before downstream activation steps. Rollback can then enumerate the rejected links. This does not cover failure during linking, failure writing the root, or arbitrary side effects of hooks. The observations below describe the old ordering.

**Impact:** The active revision can be correct while a directory still points into a failed generation. Inspecting the revision alone misses this.

## Reproduce

With the [local prerequisites](../tests/README.md), run:

```sh
cd tests
node --test --test-name-pattern='^rollback-links$' activation.test.js
```

The [fixture](../tests/activation.nix) uses the repository’s directory declarations, two small skill bundles and the locked Home Manager and deploy-rs activation code. It exits 42 after linking the next generation, before the current-generation marker is committed. The deployment process stays alive for automatic rollback.

**Expected:** The previous generation’s two skill links plus the untouched user directory.

**Observed:** The deployment failed and reactivated the old profile. The revision and current-home marker reverted, but the actual directory contained `evidence`, `hegel`, **`hegel-review`** and `local-0`. The extra link came from the failed generation. A clean retry succeeded. With a confirmation timeout **after** successful activation, rollback removed the new link.

## Mechanism

[deploy-rs reactivates the previous profile](https://github.com/serokell/deploy-rs/blob/v1.0.0/src/bin/activate.rs#L183-L246). [Home Manager identifies the old generation from current-home](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/lib-bash/activation-init.sh#L42-L69). That still denotes the previous generation on this failure path. [Orphan cleanup](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/files.nix#L437-L465) consequently does not enumerate links unique to the failed one.

This is a local recovery gap, not evidence of an incident on dev-01. The [profile mismatch](rollback-profile.md) is observable independently.
