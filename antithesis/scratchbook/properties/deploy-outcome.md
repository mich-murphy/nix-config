# Preserve the deployment outcome

`.github/deploy-dev-01.sh:35-61` hands off through `nix shell`. Check exact node and option vector at this boundary with both zero and nonzero child exits. The handoff is the last observable action here; no assertion about deploy-rs confirmation or rollback follows from it.

**Observation (coordination, lifecycle).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
