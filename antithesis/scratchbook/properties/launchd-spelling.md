# Recognize equivalent executable spellings

The message in `modules/darwin/default.nix:24-25` concerns direct execution, while the condition compares a prefix. Generate equivalent spellings of one absolute path. Do not collapse parent traversals across symlinks or infer the behavior of launchd after an upgrade. The property tests only the repository assertion.

**Observation (compatibility, wildcard).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
