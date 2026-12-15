# Consume the complete path list

`.github/push-cache.sh:21-38` receives a paths file as an argument. Compare the original distinct or repeated path sequence with the copy arguments, not a second reading by the same shell loop. A missing final newline is an inferred robustness requirement for standalone invocation, not expected output from normal `nix build`. Use a fake copy command only.

**Observation (integrity, replay).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
