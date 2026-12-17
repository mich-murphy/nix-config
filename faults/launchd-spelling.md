# An extra slash changes the launchd executable verdict

**Property:** [launchd-spelling](../tests/README.md#module-policies) · **Base:** `f7210dea79d5b1ce0d73bfd4622566305965b54a`

The direct-executable check should give the same verdict for two absolute paths differing only by a repeated interior slash.

**Fixed.** The check now normalizes redundant separators and dot components in the selected absolute executable, stopping before any parent traversal. Both paths below now fail the assertion. Arguments and relative names do not affect the check.

## Reproduce on the base revision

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

## Observed before the fix

The first result lists `launchd.daemons.example launches /nix/var/nix/profiles/0 directly`; the second is `[]`. The locked Darwin module graph did not reject the second spelling. This is an assertion mismatch, not a demonstration of an actual launch failure.

## Why it happens

`modules/darwin/default.nix:4-25` takes argv zero when Program is absent, then compares the unnormalized text against `/nix/var/nix/profiles/`. Repeated interior slashes denote the same pathname components ([POSIX pathname definition](https://pubs.opengroup.org/onlinepubs/9799919799/basedefs/V1_chap03.html#tag_03_254)). No parent traversal or symlink assumption is needed.

## Normalization review

The evaluated host also accepted `/nix/./var/nix/profiles/x`. Pinned [lib.strings.normalizePath](https://github.com/NixOS/nixpkgs/blob/5845f98838c97f955775009bea141c8e442b692c/lib/strings.nix#L741-L776) collapsed repeated slashes but retained the dot. [lib.path.subpath.normalise](https://github.com/NixOS/nixpkgs/blob/5845f98838c97f955775009bea141c8e442b692c/lib/path/default.nix#L722-L818) handled both after removing the leading slash; it requires a relative subpath and rejects `..`. Treat root and parent traversal separately. Neither function resolves symlinks.

Normalize only the [selected executable](https://github.com/nix-darwin/nix-darwin/blob/0f13334274c6c670d300fbe7d1fef7d806e43465/modules/launchd/launchd.nix#L106-L123): `Program` when present, otherwise argument zero. A safe explicit program with a profile path in argv, a later argument containing a profile path, and a sibling `profiles-old` directory all passed as controls.
