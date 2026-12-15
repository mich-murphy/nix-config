---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Antithesis fit

## Findings

- **Local generation:** All ten module properties check evaluated outputs, not runtime interleavings (`property-catalog.md:133–255`). Generated graphs, spellings and job maps broaden the concrete native checks without needing fault injection (`existing-assertions.md:17–23`).
- **Script integration:** `build-manifest`, `copy-manifest`, `fetch-stages`, `profile-handoff`, `tip-gate`, `deploy-outcome` and `deploy-cleanup` are individually amenable to scripted inputs and exits (`.github/push-cache.sh:5–38`, `.github/deploy-dev-01.sh:10–60`). `stale-skip` is correctly `Reachable`: a successful mismatched lookup forces it, with no rare timing (`properties/stale-skip.md:3`).
- **Best search candidate:** Compose fetch verification failure after link creation, retained or fresh state, a same-revision retry, and tip changes before lookup (`properties/fetch-retry.md:3`, `sut-analysis.md:19–23`). `Sometimes` fits observed recovery, not a guarantee for every healthy retry. A local sequence check should also distinguish failed verification from a verified handoff: the link alone cannot do that, and the workflow gates activation on fetch success (`.github/workflows/check.yml:99–109`).

## Assumptions

Source-only assessment at `f7210de`; one proposed driver with controlled subprocesses and no independent network faults (`deployment-topology.md:11–22`). The tip requirement ends at lookup. No tests ran.

## Open Questions

Do combinations of retained state, failures and ref changes reveal anything beyond a deterministic transition matrix? Incremental search value is unverified.
