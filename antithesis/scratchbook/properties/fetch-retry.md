# Recover on a healthy rerun

`README.md:167-169` suggests rerunning failed jobs. `.github/deploy-dev-01.sh:10-15,21-33,59-60` splits evaluation, out-link creation, verification and admission. Correlate attempts by revision, not runner identity. Explicitly rerun fetch before activate, including when verification left a link. Use a quiet final action; this is not automatic retry or remote convergence.

**Observation (recovery, replay).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
