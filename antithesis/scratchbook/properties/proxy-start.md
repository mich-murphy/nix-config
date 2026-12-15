# Bound proxy readiness attempts

`.github/nixcache.sh:7-19` builds before launching, writes a PID and probes the loopback endpoint. Substitute command outcomes, not a live server, and record each URL. Test attempts, not elapsed time, proxy identity, or availability of a particular closure.

**Observation (lifecycle, recovery).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
