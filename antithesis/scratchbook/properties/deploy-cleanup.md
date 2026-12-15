# Remove per-attempt files

`.github/deploy-dev-01.sh:35-60` installs an EXIT trap before validating the directory. Observe the directory while the fake deploy command runs and compare the parent before and after. Include a similar pre-existing directory. The workflow’s later cleanup is separate; an uncatchable kill is outside this contract.

**Observation (resources, recovery).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
