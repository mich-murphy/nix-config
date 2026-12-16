# The system-only target check skips user target units

**Property:** [unit-families](../tests/README.md#module-policies) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

A user target with the same `After` dependency as a service should receive the same rejection. This is inferred from the user-unit policy in `cf6804b`, not an explicit promise to enumerate every Home Manager family.

**Fixed.** The assertion now covers all eight unit families emitted by the pinned Home Manager module. The target example below now fails with the same diagnostic as the service control.

## Reproduce on the base revision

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

## Observed before the fix

Exit 0, output `"local-fs.target"`. As a control, change the assignment to `services.other.Unit.After = "local-fs.target";` and read back that same option. Evaluation exits 1 with `references system-only target(s) local-fs.target`. Both cases extend the repository’s Linux home; neither starts a service. This is a validation gap, not evidence that the current deployed units are affected.

## Why it happens

`modules/home/default.nix:52-58` enumerates services, timers, sockets and paths. [Home Manager](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L460-L467) also emits user targets, slices, mounts and automounts. For the generated target alone the module returned no verdict (`[]`), not a failing one.

## Upstream validation

The pinned [Home Manager options](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L25-L134) accept freeform unit directives. Stock Home Manager accepted the example, and the [NixOS typed dependency lists](https://github.com/NixOS/nixpkgs/blob/5845f98838c97f955775009bea141c8e442b692c/nixos/lib/systemd-unit-options.nix#L178-L267) also accepted `after = [ "local-fs.target" ]` on a user service. [checkUnitConfig](https://github.com/NixOS/nixpkgs/blob/5845f98838c97f955775009bea141c8e442b692c/nixos/lib/systemd-lib.nix#L294-L311) takes caller-supplied checks. None enforces this repository’s nine-name policy. [systemd-analyze verify](https://github.com/systemd/systemd/blob/v262.2/man/systemd-analyze.xml) checks loading and dependencies, not a local list of forbidden names; it was not run.
