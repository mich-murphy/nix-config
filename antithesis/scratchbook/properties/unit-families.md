# Apply the policy to sibling user units

Compare `modules/home/default.nix:52-58` with Home Manager `modules/systemd.nix:279-333,460-467`. All eight families serialize Unit sections. Check a single otherwise independent entry so zero verdicts cannot count as rejection. This extends the stated user-unit intent in commit `cf6804b`; it is not a claim about current host entries.

Sources: [locked Home Manager serializer](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L33-L71), [unit families](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/systemd.nix#L460-L467), [systemd 262.2 directives](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment-gperf.gperf.in), [dependency parser](https://github.com/systemd/systemd/blob/v262.2/src/core/load-fragment.c), [separator selection](https://github.com/systemd/systemd/blob/v262.2/src/basic/extract-word.c) and [whitespace](https://github.com/systemd/systemd/blob/v262.2/src/fundamental/string-util.h).

**Observation (contracts, compatibility).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
