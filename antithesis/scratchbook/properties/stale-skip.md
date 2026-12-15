# Reach a successful superseded rerun

`.github/deploy-dev-01.sh:28-33` emits both revisions in the notice. Force unequal revisions with successful lookup, and require both values in the output. Cover the outcome rather than merely reaching the comparison. The gate property alone need not generate a stale sample.

**Observation (concurrency, replay).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
