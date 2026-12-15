# The BindTo alias escapes the user-unit dependency check

**Property:** [unit-directives](../antithesis/scratchbook/properties/unit-directives.md) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

Equivalent dependency spellings should yield the same rejection. This counterexample needs no assumption about unrelated directives.

## Reproduce

Run from the repository root with the [test prerequisites](../tests/README.md).

```sh
nix eval --offline --impure --json --expr '
  let
    home = (builtins.getFlake (toString ./.)).homeConfigurations."dev@dev-01";
    result = home.extendModules { modules = [{
      systemd.user.services.alias.Unit.BindTo = "local-fs.target";
    }]; };
  in result.config.systemd.user.services.alias.Unit.BindTo'
```

## Observed

Exit 0, output `"local-fs.target"`. As a control, change the assignment to `services.alias.Unit.BindsTo = "local-fs.target";` and read back that same option. Evaluation exits 1 with `references system-only target(s) local-fs.target`. Both cases extend the repository’s Linux home; neither starts a service. This is a validation gap, not evidence that the current deployed units are affected.

## Why it happens

`modules/home/default.nix:20-28` includes `BindsTo` but not `BindTo`. Both map to `config_parse_unit_deps` with `UNIT_BINDS_TO` in [systemd 262.2](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment-gperf.gperf.in). The Home Manager module accepts the alternative key.
