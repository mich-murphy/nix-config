---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Implementability

## Findings

All 19 properties have plausible local observation points; none needs internal SDK probes. For the nine shell properties, capture subprocess argv, status and output alongside manifest bytes, symlink text and directory state. Supply a dummy signing key for copy. Correlate fetch-retry by revision and attempt: fail verification after creating the link, rerun fetch successfully, then activate once with a matching tip. Keep whitespace-root cleanup separate: a tip match does not guarantee handoff if SSH setup rejects the directory.

For the ten module properties, force only selected outputs. Compare named assertion records, treating missing records as distinct from rejection. Stub the symlink constructor and capture Mole’s `agentLogs` derivation input without building its package. Read skill declarations without activating a home.

## Cited evidence

- `.github/push-cache.sh:8–38`; `.github/deploy-dev-01.sh:10–60`; `properties/fetch-retry.md:3–5`.
- `modules/home/default.nix:28–58,92–103`; `modules/darwin/default.nix:4–41`; `modules/home/live-files.nix:19–27`; `modules/home/agents.nix:28–43`; `modules/home/mac/mole.nix:25–30`.
- `deployment-topology.md:11–22`; `existing-assertions.md:11–23`.

## Assumptions

One offline Linux container, disposable roots, bounded command doubles and a preloaded locked Nix library. The Nix fixtures observe repository decisions, not host activation or service behavior.

## Open Questions

Can selective fixture evaluation force these outputs offline without pulling platform packages? Runtime cost and fixture viability are unverified. Which locked unit families and directives can the local fixtures substantiate independently?
