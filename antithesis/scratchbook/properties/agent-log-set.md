# Keep all enabled agent logs

`modules/home/mac/mole.nix:8-39`, `README.md:248-251` and `dfa774b` identify the boundary: `agentLogs` goes into a derivation via `passAsFile`, separately from defaults. Compare a multiset, not order; names like Logs-old must not qualify. This checks the contribution, not execution of the cleaner.

**Observation (resources, integrity).** No corresponding SDK event exists. Observe the evaluated module output in the driver. No internal timing probe needed. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
