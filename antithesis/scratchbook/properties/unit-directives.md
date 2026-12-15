# Apply the policy to equivalent dependency directives

`modules/home/default.nix:20-28` enumerates keys. Locked Home Manager accepts freeform Unit attributes. Compare the directive table in systemd with the listed relations, including `BindTo` versus `BindsTo`. Restrict the contract to dependency directives that can refer to target units, not arbitrary free text or path directives.

Sources: [locked Home Manager serializer](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L33-L71), [unit families](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L460-L467), [systemd 262.2 directives](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment-gperf.gperf.in), [dependency parser](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment.c), [separator selection](https://github.com/systemd/systemd/blob/v262.2/src/basic/extract-word.c) and [whitespace](https://github.com/systemd/systemd/blob/v262.2/src/fundamental/string-util.h).

**Observation (contracts, compatibility).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
