# Stop at the first failed fetch stage

`.github/deploy-dev-01.sh:10-15` and `.github/workflows/check.yml:97-109` separate the runner steps. Observe command arguments including the same link, recursive verification and required signature count. Check the child status independently of the on-disk link. This tests orchestration, not the Nix verifier.

**Observation (recovery, coordination).** No corresponding SDK event exists. Observe at the driver’s child-process boundary; record attempt, ordered calls and exit status. See [inventory](../existing-assertions.md).

## Open Questions

None within this boundary.
