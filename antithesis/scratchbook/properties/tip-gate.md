# Respect the observed main tip

`README.md:117-119,167-169` and `.github/deploy-dev-01.sh:28-33,59-60` motivate testing returned SHA and status together. Record the requested remote and full ref as well as the deploy arguments. The sample is not a lock on main; a stronger claim about the remote start time needs a separate observer.

**Observation (concurrency, coordination).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
