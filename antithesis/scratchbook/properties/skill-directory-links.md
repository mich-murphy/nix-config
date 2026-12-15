# Preserve skill directory layout

`modules/home/agents.nix:28-43` selects a platform bundle then maps names to sources. The diff between `d08e3d2` and `eeb5168` shows why the directory rather than its leaves matters. Inspect declarations, including any recursive flag and whole-root entry. This does not run Home Manager’s link collision checks.

**Observation (replay, lifecycle).** No corresponding SDK event exists. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
