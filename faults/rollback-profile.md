# Home Manager’s profile still selects the failed generation after rollback

**Fixed for the dev-01 deployment wrapper:** [driver 1](../modules/home/deploy.nix) leaves selection to deploy-rs. Existing installations require an [audited handoff](../README.md#hand-off-an-existing-dev-01-profile). Rolling back across the migration runs the old wrapper, which can recreate its selector. The observations below describe the previous driver 0 setup.

**Impact:** Two local profile paths disagree on which generation is active. A tool following the Home Manager profile may see a different generation from deploy-rs.

## Reproduce

With the [local prerequisites](../tests/README.md), run:

```sh
cd tests
node --test --test-name-pattern='^rollback-profile$' activation.test.js
```

Activate the previous generation, then make the next activation exit 42 after its link step. Allow the real deploy-rs process to roll back. Compare resolved activation scripts, not just generation numbers.

**Observed:** In a clean temporary home, `~/.local/state/nix/profiles/home` returned to generation 1. The revision and `home-manager/gcroots/current-home` agreed with it. But `~/.local/state/nix/profiles/home-manager` still selected generation 2. The two `activate` paths resolved to different store objects. They agreed after a separate test that withheld confirmation only after successful activation.

## Mechanism

[Home Manager’s write boundary](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/home-environment.nix#L725-L743) updates its profile before linking. The [current-home marker](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/home-environment.nix#L925-L941) is updated only after the activation actions finish. On [deploy-rs reactivation](https://github.com/serokell/deploy-rs/blob/v1.0.0/src/bin/activate.rs#L183-L246), the old marker matches the generation being restored, so Home Manager logs `No change so reusing latest profile generation` instead of updating its profile.

Agreement is an inferred recovery requirement. This does not mean deploy-rs failed to roll back its own profile or that a real host was changed.
