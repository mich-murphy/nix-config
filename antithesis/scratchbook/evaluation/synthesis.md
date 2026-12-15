---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Portfolio review

The four lens notes evaluate the first 19 entries, before gap filling. The resulting [catalog](../property-catalog.md) has **23 properties**: 21 safety checks, one recovery scenario and one stale-skip witness. All have local Hegel counterparts. The assertion labels describe a future hosted workload, not reported SDK results.

## Decisions

- **Gap — [coverage](coverage-balance.md).** Added `proxy-start`, `proxy-stop` and `copy-cleanup` after targeted review of `.github/nixcache.sh:7-25` and `.github/push-cache.sh:29-38`. They check the probe boundary, PID argument and cleanup on both copy outcomes. They cannot prove which process answered or whether a signal took effect.
- **Refinement — [implementability](implementability.md).** Require valid setup for the matching-tip case. Exercise whitespace-root rejection separately. A missing user-unit verdict is not a rejection. Use the locked Home Manager and nix-darwin graphs as independent reproductions of generator findings.
- **Refinement — [search fit](antithesis-fit.md).** Separate the status of verification from link identity. Force the first error and observe a fresh fetch before a same-revision handoff, including when an earlier link remains. Test ref movement separately. A successful retry is not proof of universal safety. CI, not the activate subcommand, supplies verify-before-activate ordering (`.github/workflows/check.yml:97-109`). Fresh review added `workflow-handoff` to check that declaration alongside a modeled success gate. It also added positive controls for expanded unit cases and pinned the check-discovery expression.
- **Boundary — [wildcard](wildcard.md).** Hold the checkout and revision fixed within a job. Compare directory declarations against the per-skill layout restored in `eeb5168`. Compatibility with a previously activated home needs a real filesystem transition; a generated link map cannot establish that.

## Local verification and limits

The question was whether generated cases would expose faults in the existing code, without fixing them. Compare each decision or trace to the catalog oracle on the recorded base, keeping the locked library and temporary-root isolation fixed. One independently reproduced violation is a finding; classify by cause, not by number of generated witnesses. The budgets are exploratory, not confidence estimates.

- The initial `CASES=1000` runs reported 6 passes and 4 failures for modules, 11 passes and 1 failure for scripts before the workflow property was added. After review, the same budget gave 12 passes and the same manifest failure for scripts. The three revised unit properties again shrank to the tab, target and alias cases. Failing cases shrink rather than finishing the budget. A separate 100,000-edge activation input gave `[false,true]` for the missing-reference and complete-reference entries respectively.
- [Tab separation](../../../faults/unit-whitespace.md), [unit families](../../../faults/unit-families.md), [directive spelling](../../../faults/unit-directives.md), [executable spelling](../../../faults/launchd-spelling.md) and [manifest termination](../../../faults/copy-manifest.md) each have a standalone reproduction. These are not observed production incidents.
- **Harness ledger:** the initial module smoke run also failed `live-file-source`. JSON serialization of a Nix path copied it to a store path before comparison. The adapter now uses `toString` on path values before serialization, preserving the exact selected source. The original oracle and both modes remain. The CI smoke run found the manifest mismatch; the final test compares the same roots with and without the terminator.
- **Review scope:** both script modes of each helper, the two flake platforms, three Darwin collections and eight emitted unit families are represented. Current host checks already exercise concrete package, cache setting and SSH outputs. No property here runs app settings merges, hook repair, native UI patches, the Mole defaults parser, an actual proxy or a machine switch. A synthetic implementation of those upstream behaviors would not verify them.

## Assumptions

Bash command doubles isolate the outside world. The repository’s build branch emits simple check names; path lists use one path per record. Hegel is appropriate for declarations and process protocols, not browser or terminal interaction. No hosted run or Antithesis tenant is required to reproduce the findings.

## Open Questions

The portfolio favors local admission and generation over post-activation behavior. Whether to prioritize real rollback, integration repair or migration of existing homes next requires an operator decision and a disposable target. The evidence for this limitation is the split between the link and stage observations above and the documented host outcomes in `README.md:178-185,197-213`.
