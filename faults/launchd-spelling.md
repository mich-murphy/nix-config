# An extra slash changes the launchd executable verdict

**Property:** [launchd-spelling](../antithesis/scratchbook/properties/launchd-spelling.md) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

The direct-executable check should give the same verdict for two absolute paths differing only by a repeated interior slash.

## Reproduce

Run from the repository root with the [test prerequisites](../tests/README.md).

```sh
nix eval --offline --impure --json --expr '
  let
    host = (builtins.getFlake (toString ./.)).darwinConfigurations.mut1ny;
    check = program:
      let cfg = (host.extendModules { modules = [{
        launchd.daemons.example.serviceConfig.ProgramArguments = [ program ];
      }]; }).config;
      in map (a: a.message) (builtins.filter (a: !a.assertion) cfg.assertions);
  in map check [ "/nix/var/nix/profiles/0" "/nix//var/nix/profiles/0" ]'
```

## Observed

The first result lists `launchd.daemons.example launches /nix/var/nix/profiles/0 directly`; the second is `[]`. The locked Darwin module graph did not reject the second spelling. This is an assertion mismatch, not a demonstration of an actual launch failure.

## Why it happens

`modules/darwin/default.nix:4-25` takes argv zero when Program is absent, then compares the unnormalized text against `/nix/var/nix/profiles/`. Repeated interior slashes denote the same pathname components ([POSIX pathname definition](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap03.html#tag_03_254)). No parent traversal or symlink assumption is needed.
