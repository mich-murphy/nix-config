---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Which checks share a failure mode?

## CI

- `build-manifest` → `copy-manifest`: output completeness and consumer fidelity compose only if the file survives unchanged. Neither proves availability at fetch. `copy-cleanup` also covers the error exit, independent of manifest contents.
- `proxy-start` and `proxy-stop` bracket CI usage; readiness and PID targeting are independent of copy success and each other.
- `fetch-stages` → `profile-handoff` → `tip-gate`: `workflow-handoff` checks the CI step order and default success gate in addition to the individual scripts. A matching link alone proves neither prior success nor the age of a Git sample. `stale-skip` witnesses one gate outcome; it cannot replace the safety property.
- `fetch-retry` crosses all three stages in two attempts. A positive recovery does not dominate first-error testing. `deploy-outcome` and `deploy-cleanup` observe different side effects of the same terminal call.

## Generated declarations

- `unit-relations` is the baseline for `unit-whitespace`, `unit-families` and `unit-directives`. Vary one dimension at a time to localize three different ways a relation could disappear. `activation-references` is also graph-shaped but only tests name existence.
- `launchd-program` selects an executable; `launchd-spelling` tests path equivalence. `agent-log-set` instead inspects Home Manager agents, not the nix-darwin job collections.
- `live-file-source` and `skill-directory-links` concern source selection and link granularity respectively. Neither proves that an existing home will accept the change.

## Assumptions

Arrows describe data or control flow, not logical implication.

## Open Questions

None beyond the [catalog](property-catalog.md).
