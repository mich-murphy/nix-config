# Clean up after a copy attempt

`.github/push-cache.sh:29-38` installs an EXIT trap around copy. Use an inert fixture and a command double, never a real cache or signing operation. Compare neighboring and newly created directories before the workflow’s independent final sweep. No hard-kill guarantee.

**Observation (resources, recovery).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
