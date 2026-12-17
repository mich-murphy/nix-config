# A tab hides a system-only user-unit dependency

**Property:** [unit-whitespace](../tests/README.md#module-policies) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

The user-unit check should reject `local-fs.target` regardless of whether a space or tab separates it from `default.target`.

**Fixed.** `relationTargets` splits scalar and list entries on systemd’s space, tab, CR and LF separators. The tabbed example below now triggers the same assertion as the space-separated control.

## Reproduce on the base revision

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

## Observed before the fix

Exit 0, output `"default.target\tlocal-fs.target"`. As a control, change the assignment to `services.tab.Unit.After = "default.target local-fs.target";` and read back that same option. Evaluation exits 1 with `references system-only target(s) local-fs.target`. Both cases extend the repository’s Linux home; neither starts a service. This is a validation gap, not evidence that the current deployed units are affected.

## Why it happens

`relationTargets` splits on the literal space in `modules/home/default.nix:28-32`. It sees one combined token. The [locked Home Manager serializer](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L33-L71) preserves tabs. Systemd 262.2’s [dependency parser](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment.c) uses the default [whitespace separators](https://github.com/systemd/systemd/blob/v262.2/src/fundamental/string-util.h), including tabs.
