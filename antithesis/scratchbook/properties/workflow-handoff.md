# Check verification before activation

`.github/workflows/check.yml:97-109` puts fetch before activate, with an intervening tailnet step. Neither script step overrides the [default success condition](https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#status-check-functions) or continues on error. `.github/deploy-dev-01.sh:10-26` writes the profile link before verifying it. A matching link may therefore remain even if verification fails.

**Observation (coordination, recovery).** Parse the actual workflow, check the step commands, order and lack of overrides, then execute those commands with the default success gate in a single temporary root. Vary the first failing command and the observed tip. Record the command trace; a lookup after failed verification is already too late. [No SDK assertion exists](../existing-assertions.md). No internal probe is needed.

## Assumptions

The checkout stays fixed, unrelated steps succeed, and the driver models the gate, not the GitHub runner. This does not establish that invoking activate independently proves verification.

## Open Questions

None within this boundary.
