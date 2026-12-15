# Recognize system-only target names

`modules/home/default.nix:8-58` defines nine prohibited names, including network and filesystem targets. Draw labeled tokens before formatting; never reparse with the implementation’s delimiter. Include unrelated descriptions as a negative control. The current Moshi service (`modules/home/moshi.nix:111-122`) does not exercise the relation matrix.

Sources: [locked Home Manager serializer](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L33-L71), [unit families](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L460-L467), [systemd 262.2 directives](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment-gperf.gperf.in), [dependency parser](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment.c), [separator selection](https://github.com/systemd/systemd/blob/v262.2/src/basic/extract-word.c) and [whitespace](https://github.com/systemd/systemd/blob/v262.2/src/fundamental/string-util.h).

**Observation (contracts).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
