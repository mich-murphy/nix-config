---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Existing assertions

No Antithesis SDK imports or assertions were found in tracked source at the recorded commit. The only matches were input metadata in `flake.lock` (plugin, skills and package origins).

```sh
git grep -inE 'antithesis|assert_(always|sometimes|reachable|unreachable)|assert(Always|Sometimes|Reachable|Unreachable)' f7210de
```

## Native checks, not SDK events

- `modules/home/default.nix:33-55,92-103`: user unit relations and activation ordering references.
- `modules/darwin/default.nix:4-41`: direct launchd executable selection.
- `modules/home/live-files.nix:19-27`: repository path existence.
- `modules/home/mac/ssh.nix:46-59` and `modules/home/moshi.nix:84-87`: reference consistency and app-copy prerequisite.
- `flake.nix:95-197,249-258`: evaluated host checks, SSH configuration, cache settings and tool versions. These run on concrete configurations, not generated ones.

## Assumptions

Scan covers this checkout, not compiled upstream closures or the contents of flake inputs.

## Open Questions

None for this revision.
