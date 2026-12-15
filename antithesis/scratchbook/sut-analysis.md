---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# What a generation changes

This repository turns a locked flake into two different kinds of user environment. The operator switches a Mac locally; a merge normally changes a Linux home via CI. A build, a successful CI job and a usable home are three different observations.

## From source to disk

- **Architecture and product (1, 10).** `flake.nix:31-83,236-257` composes shared overlays and modules with either nix-darwin plus embedded Home Manager on mut1ny or standalone Home Manager on dev-01. The latter is wrapped by deploy-rs. OS bootstrap and the fallback in `README.md:137-156` are outside the normal workflow.
- **State and wildcard (2, 12).** A revision records a generation, not necessarily the contents an application reads. Compare `modules/home/live-files.nix:8-27` with `hosts/dev-01/home.nix:15`: mutable checkout targets on Mac versus snapshot paths on Linux. Regular app settings, log files and integration state live beyond a generation. Changing a directory link to many leaf links changes upgrade behavior even with identical bytes (compare `d08e3d2` with `eeb5168`, `modules/home/agents.nix:28-43`).
- **Failure history (6).** The latter commit describes a rollback; the tree confirms the link-layout change, not the remote incident. Similarly `dfa774b` adds the derivation of Mole exclusions from enabled launchd jobs; the regression target is the generated list, not a claim about a running cleaner. Plannotator’s upstream race patch and tests are built separately (`pkgs/plannotator-tui/package.nix:11-42,67-69`).

## Ordering and partial failure

- **Concurrency, dependencies and assumptions (3, 9, 11).** `.github/workflows/check.yml:12-14,39-109` groups runs by event/ref, builds a native matrix and gates deploy on build. A newline manifest connects build and copy. A local HTTP proxy, GitHub ref lookup and the remote deploy are separate failure boundaries. Probe success in `.github/nixcache.sh:7-19` says neither which process answered nor which closures are available. The 30 attempts do not bound a stalled request.
- **Safety and degradation (4, 8).** `.github/deploy-dev-01.sh:10-60` separates fetch/verify from activate. A link records a target, not verification success; CI step ordering matters. The tip comparison samples main once; it cannot prove freshness through activation. A superseded job can exit zero without deploying. Distinguish a failed lookup, a changed tip and deploy failure.
- **Progress (5).** Test a clean rerun after a failed fetch or stale skip. Do not infer a delivery deadline. The README’s automatic rollback claim (lines 178-185) needs an actual isolated host; manual fallback does not promise it. Activation ordering (`modules/home/default.nix:92-103`) cannot exclude concurrent app saves. Herdr and Moshi may warn rather than fail (`modules/home/herdr.nix:72-103`, `modules/home/moshi.nix:58-79`); a socket is not proof that hooks work. Launchd KeepAlive and systemd restart declarations are not readiness checks.

## Existing coverage (7)

See [assertion inventory](existing-assertions.md). Hooks test rule fixtures, and flake checks build specific host outputs. They do not vary the activation graph, unit grammar, job maps, previous link layouts or CI command outcomes. The highest-value local targets are the repository’s own policy decisions and the shell transitions between tools. GUI patches, display timing and upstream application internals need different targets.

## Assumptions

Source analysis of the recorded revision, not measurements of either host. Numbers identify the twelve discovery perspectives. No external incident reports used.

## Open Questions

Which real host image and disposable home can be used to check rollback and concurrent application writes? These remain outside local evaluation.
