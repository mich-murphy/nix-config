# Check both directions of activation ordering

`modules/home/default.nix:92-103` emits one assertion per entry. Compare by entry name with an independent set of graph vertices. `modules/home/herdr.nix:72-90` and `modules/home/moshi.nix:9-19,133` illustrate the dependency on settings steps. Reference existence is not a test for cycles.

**Observation (lifecycle).** A native Nix assertion exists, not an SDK comparison. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
