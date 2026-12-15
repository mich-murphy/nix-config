# Choose the correct file source

`modules/home/live-files.nix:8-27`, `hosts/dev-01/home.nix:15` and `README.md:197-213` distinguish the two modes. Directory inputs are intentional (`modules/home/mac/karabiner.nix:6`). Observe the argument sent to the symlink constructor, not an activated link. Snapshot existence does not promise a populated checkout.

**Observation (integrity, lifecycle).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
