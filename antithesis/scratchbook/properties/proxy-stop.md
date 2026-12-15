# Target the recorded proxy on stop

`.github/nixcache.sh:21-25` reads the PID file, tolerates a failed signal and tails the log. Intercept the shell builtin; never signal a real process. The property does not establish liveness, ownership after PID reuse, or removal of the PID file.

**Observation (lifecycle, resources).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
