---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Minimal deployment plan

One Linux container, **config-driver**, one replica, no listeners or inter-container links. This is a plan, not a launched environment. The SUT is a collection of expressions and short-lived scripts, not a daemon.

## Build and run

1. Build a new image from the official Nix image, preloading the flake’s locked nixpkgs library, Bash, coreutils, Git metadata for the checkout, Node and the locked test dependencies. Preserve the repository layout. Test offline evaluation and a disposable symlink before snapshotting; no production home, live cache, host mounts or deployment access.
2. Use a long-lived client entrypoint. Emit SDK setup complete only after preflight. Place executable commands under `/opt/antithesis/test/v1/config/`; put helpers outside it or prefix them with `helper_`. Use a cataloged SDK in the driver, not the shell scripts. Confirm [JavaScript SDK availability](https://antithesis.com/docs/reference/sdk/javascript_sdk/) first; a Python SDK driver can instead consume per-case JSON observations.
3. A `serial_driver_` command should run a generated sequence in its own temp root. Persist the expected revision, phase, command outcome and actual link across actions in that sequence. Vary command failure, ref movement and retries at external process boundaries. A final `eventually_` command can replay a failed fetch with healthy dependencies and check the subsequent handoff. Do not infer that a retry occurred just because a fresh fetch worked.
4. Run pure module policies locally first. In simulation, spend time on transitions, not repeated deterministic evaluation. Feed SDK random choices into action selection and record the actual inputs; Hegel locally shrinks generated cases. Report each invariant under its catalog slug.

## Assumptions

The external commands are controlled test doubles. One container means no independent network faults; inject failures at the command boundary. No node termination, clock faults or thread instrumentation required. Do not simulate a remote rollback by changing a local link. A real rollback experiment needs a separate disposable Linux target, previous generation and a confirmation observer; Darwin activation needs a Mac.

## Open Questions

Hosted SDK access and the disposable host image are unverified. Neither is required by the local suite.
