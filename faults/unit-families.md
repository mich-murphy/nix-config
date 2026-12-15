# The system-only target check skips user target units

**Property:** [unit-families](../antithesis/scratchbook/properties/unit-families.md) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

A user target with the same `After` dependency as a service should receive the same rejection. This is inferred from the user-unit policy in `cf6804b`, not an explicit promise to enumerate every Home Manager family.

## Reproduce

Run from the repository root with the [test prerequisites](../tests/README.md).

```sh
nix eval --offline --impure --json --expr '
  let
    home = (builtins.getFlake (toString ./.)).homeConfigurations."dev@dev-01";
    result = home.extendModules { modules = [{
      systemd.user.targets.other.Unit.After = "local-fs.target";
    }]; };
  in result.config.systemd.user.targets.other.Unit.After'
```

## Observed

Exit 0, output `"local-fs.target"`. As a control, change the assignment to `services.other.Unit.After = "local-fs.target";` and read back that same option. Evaluation exits 1 with `references system-only target(s) local-fs.target`. Both cases extend the repository’s Linux home; neither starts a service. This is a validation gap, not evidence that the current deployed units are affected.

## Why it happens

`modules/home/default.nix:52-58` enumerates services, timers, sockets and paths. Home Manager also emits user targets, slices, mounts and automounts. For the generated target alone the module returned no verdict (`[]`), not a failing one. The repro below confirms the target case.
