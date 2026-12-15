# A tab hides a system-only user-unit dependency

**Property:** [unit-whitespace](../antithesis/scratchbook/properties/unit-whitespace.md) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

The user-unit check should reject `local-fs.target` regardless of whether a space or tab separates it from `default.target`.

## Reproduce

Run from the repository root with the [test prerequisites](../tests/README.md).

```sh
nix eval --offline --impure --json --expr '
  let
    home = (builtins.getFlake (toString ./.)).homeConfigurations."dev@dev-01";
    result = home.extendModules { modules = [{
      systemd.user.services.tab.Unit.After = "default.target\tlocal-fs.target";
    }]; };
  in result.config.systemd.user.services.tab.Unit.After'
```

## Observed

Exit 0, output `"default.target\tlocal-fs.target"`. As a control, change the assignment to `services.tab.Unit.After = "default.target local-fs.target";` and read back that same option. Evaluation exits 1 with `references system-only target(s) local-fs.target`. Both cases extend the repository’s Linux home; neither starts a service. This is a validation gap, not evidence that the current deployed units are affected.

## Why it happens

`relationTargets` splits on the literal space in `modules/home/default.nix:28-32`. It sees one combined token. The locked Home Manager serializer preserves tabs, and systemd’s dependency parser treats horizontal tabs as separators.
