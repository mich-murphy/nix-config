# Use the executable, not every argument

`modules/darwin/default.nix:4-41` maps daemons, agents and user agents independently. The locked nix-darwin `modules/launchd/launchd.nix:106-123` documents selection. Include ordinary paths with a similar prefix and profile arguments to `/bin/sh`. With no executable the prefix check alone should not fail; plist validity is separate.

**Observation (compatibility).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
