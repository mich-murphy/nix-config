# Preserve horizontal whitespace equivalence

`modules/home/default.nix:28-33` splits on literal spaces. Home Manager’s `modules/systemd.nix:33-71` preserves string values. The systemd dependency parser uses default whitespace including tabs. Compare valid tokens with space, tab and mixed separators; do not treat embedded newlines as ordinary field content.

Sources: [locked Home Manager serializer](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L33-L71), [unit families](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L460-L467), [systemd 262.2 directives](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment-gperf.gperf.in), [dependency parser](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment.c), [separator selection](https://github.com/systemd/systemd/blob/v262.2/src/basic/extract-word.c) and [whitespace](https://github.com/systemd/systemd/blob/v262.2/src/fundamental/string-util.h).

**Observation (contracts, compatibility).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
