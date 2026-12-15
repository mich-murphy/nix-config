---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Coverage balance

## Findings

- The catalog proposes 17 safety, one liveness (`fetch-retry`), and one reachability (`stale-skip`) property. Six cover unit/launchd policy; build, publication, and deploy have safety checks, but progress and reachability concentrate on deploy ([catalog](../property-catalog.md#ci-transitions)).
- Cache startup/shutdown has no property: probe failure then healthy restart, and stop targeting the recorded process, are missing local outcomes (`.github/nixcache.sh:7–25`; workflow `:62–75,97–114`). Manifest coverage also stops short of signing-key cleanup after copy failure (`.github/push-cache.sh:33–38`).
- Fetch failure and matching-link admission are checked separately; neither specifies that failed verification leaving a matching link must suppress activation in the same workflow attempt ([handoff](../properties/profile-handoff.md#require-the-evaluated-profile); `.github/workflows/check.yml:97–109`).
- Skill layout and log protection retain history-backed coverage (`eeb5168`, `dfa774b`), but activation graph membership misses Herdr/Moshi warning-to-repair replay and optional Antigravity selection (`modules/home/herdr.nix:57–62,72–103`; `modules/home/moshi.nix:58–79`).

## Assumptions

Static review only. One planned driver uses command doubles; no real rollback, service readiness, or platform activation claims ([topology](../deployment-topology.md#assumptions)). Native checks are not SDK coverage ([inventory](../existing-assertions.md#native-checks-not-sdk-events)).

## Open questions

Should local workflow checks enforce verify-before-activate, or leave that ordering as an explicit assumption of script-level coverage?
