---
sut_path: /Users/michael/dev/nix-config
commit: f7210dea79d5b1ce0d73bfd4622566305965b54a
updated: 2026-12-16
external_references: []
scope_reply: "ensure you're operating on the latest code"
scope_status: No external SUT references supplied; not an explicit directory-only answer.
---

# Configuration and deployment properties

Each slug is both a Hegel test name and the proposed unique SDK message. P0 gates deployment, P1 protects correctness on each change, P2 distinguishes a coverage outcome. Priority measures impact, not hosted search value. Start simulation with CI transitions; use local generation for deterministic module policies.

## Assumptions

The contracts below concern the repository’s decisions at its interfaces, not the internals of Nix, systemd, launchd or GitHub. The user-unit family, directive and executable-spelling extensions are inferred from the stated policy, beyond the literal current checks. Compare against [source evidence](existing-assertions.md), not deployed host state. Assertion semantics follow [Antithesis](https://antithesis.com/docs/product/writing_tests/assertions/). No SDK instrumentation is installed.

## Open Questions

Does the operator require main to remain current through remote activation? This catalog checks the observed tip only. See [topology](deployment-topology.md) for hosted and host-level limits.

## CI transitions

Observe commands, files and statuses independently. A healthy retry is an explicit action.

### build-manifest — Build every native check

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | The build phase requests each discovered native check once and publishes exactly the nonempty output from a successful build. |
| Invariant | `Always(arguments = native installables and manifest = emitted paths on success; failed evaluation, build or empty output implies nonzero exit)`. Every observation must agree. |
| Antithesis angle | Fail evaluation or interrupt output after a prefix. Treat exit status, not a surviving file, as the commit point. |
| Why it matters | Skipping a host check can leave the next job without its profile. [Evidence](properties/build-manifest.md) |

**Open Questions:** None within this boundary.

### copy-manifest — Consume the complete path list

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | A nonempty manifest passes every listed root to copy, even when the last line lacks a newline; an empty one fails without copying. |
| Invariant | `Always(copy arguments = all records, or empty input rejected)`. Every observation must agree. |
| Antithesis angle | Drop only the final newline, not any path bytes, between build and copy. |
| Why it matters | Accepting just a prefix could leave an output unpublished. [Evidence](properties/copy-manifest.md) |

**Open Questions:** None within this boundary.

### copy-cleanup — Clean up after a copy attempt

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | A completed copy attempt propagates its exit code and leaves no attempt directory behind. |
| Invariant | `Always(result = child status and only the neighboring fixture directory remains)`. Every observation must agree. |
| Antithesis angle | Return an error from copy after its temporary directory has been created. |
| Why it matters | Later jobs must not inherit another attempt’s temporary files. [Evidence](properties/copy-cleanup.md) |

**Open Questions:** None within this boundary.

### proxy-start — Bound proxy readiness attempts

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | After a successful build, start succeeds exactly on a successful probe in the first thirty attempts. |
| Invariant | `Always(probe count = first success capped at 30, or zero after a build failure; status agrees)`. Every observation must agree. |
| Antithesis angle | Generate the first healthy response, including the last attempt and one beyond it. |
| Why it matters | A false ready signal lets subsequent steps proceed too early. [Evidence](properties/proxy-start.md) |

**Open Questions:** None within this boundary.

### proxy-stop — Target the recorded proxy on stop

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Stop requests TERM for the recorded PID exactly once or sends nothing if the file is absent. |
| Invariant | `Always(recorded signal arguments match the prior PID file and stop completes)`. Every observation must agree. |
| Antithesis angle | Remove the PID file or log before teardown. |
| Why it matters | Skipping cleanup can leave a previous attempt running. [Evidence](properties/proxy-stop.md) |

**Open Questions:** None within this boundary.

### fetch-stages — Stop at the first failed fetch stage

| Field | Contract |
| --- | --- |
| Type | P0 · Safety |
| Property | Fetch evaluates the profile derivation, requests a substitute-only build and verifies the resulting closure, in order. |
| Invariant | `Always(trace = prefix ending at first failure, with zero status iff all three succeed)`. Every observation must agree. |
| Antithesis angle | Fail each command separately, including verification after link creation. |
| Why it matters | The next step must not treat a partially fetched closure as ready. [Evidence](properties/fetch-stages.md) |

**Open Questions:** None within this boundary.

### profile-handoff — Require the evaluated profile

| Field | Contract |
| --- | --- |
| Type | P0 · Safety |
| Property | A missing or different staged link, or evaluation failure, prevents even a tip lookup. |
| Invariant | `Always(lookup reached iff profile evaluation succeeds and readlink equals the expected path, given required environment)`. Every observation must agree. |
| Antithesis angle | Retain or replace the previous attempt’s link between steps. |
| Why it matters | A rerun must not hand off another generation. [Evidence](properties/profile-handoff.md) |

**Open Questions:** None within this boundary.

### tip-gate — Respect the observed main tip

| Field | Contract |
| --- | --- |
| Type | P0 · Safety |
| Property | With valid setup and the right staged profile, only a successful lookup matching the run SHA admits deployment. |
| Invariant | `Always(deploy called once on match, never on mismatch or failed lookup; stale skip succeeds, lookup error fails)`. Every observation must agree. |
| Antithesis angle | Move main between fetch and lookup; inject Git errors with or without stdout. |
| Why it matters | A stale success must not be mistaken for an activation. [Evidence](properties/tip-gate.md) |

**Open Questions:** None within this boundary.

### stale-skip — Reach a successful superseded rerun

| Field | Contract |
| --- | --- |
| Type | P2 · Reachability |
| Property | Exercise the explicit stale notice without a deploy call. |
| Invariant | `Reachable(stale notice and zero exit and no handoff)`. The branch outcome itself is the goal. |
| Antithesis angle | Advance the ref after staging, then rerun the old revision. |
| Why it matters | Distinguishes intended skips from early failures or a suite that only draws matching tips. [Evidence](properties/stale-skip.md) |

**Open Questions:** None within this boundary.

### workflow-handoff — Check verification before activation

| Field | Contract |
| --- | --- |
| Type | P0 · Safety |
| Property | The workflow runs fetch before activate and requires fetch success in the same attempt. |
| Invariant | `Always(no activate commands after a failed fetch; verified fetch reaches the tip check, then deploy only on match)`. Each attempt must qualify independently. |
| Antithesis angle | Leave a matching link behind after failed verification or advance main before a successful handoff. |
| Why it matters | A file alone cannot establish verification. [Evidence](properties/workflow-handoff.md) |

**Open Questions:** None within this boundary.

### fetch-retry — Recover on a healthy rerun

| Field | Contract |
| --- | --- |
| Type | P1 · Liveness |
| Property | After a failed fetch, a healthy same-revision rerun can fetch, verify and reach deploy. |
| Invariant | `Sometimes(first failed and retry verified and same revision handed off once)`. One correlated recovery must succeed; not a deadline. |
| Antithesis angle | Replay with either retained or fresh runner state and stable main. |
| Why it matters | Recovery should not require another commit. [Evidence](properties/fetch-retry.md) |

**Open Questions:** None within this boundary.

### deploy-outcome — Preserve the deployment outcome

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | An admitted request for dev-01 invokes deploy once and propagates its status. |
| Invariant | `Always(status = deployment status and exactly one dev-01 invocation with local builds disabled)`. Every observation must agree. |
| Antithesis angle | Fail the last subprocess after all earlier stages succeed. |
| Why it matters | CI must distinguish failure from a completed handoff. [Evidence](properties/deploy-outcome.md) |

**Open Questions:** None within this boundary.

### deploy-cleanup — Remove per-attempt files

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Ordinary success and error exits remove only this attempt’s temporary directory. |
| Invariant | `Always(no new temporary directory remains and pre-existing sentinel survives)`. Every observation must agree. |
| Antithesis angle | Fail deploy or supply a temporary root containing whitespace to take the early exit. |
| Why it matters | Retries should neither inherit transient files nor lose a neighbor’s files. [Evidence](properties/deploy-cleanup.md) |

**Open Questions:** None within this boundary.

## Module decisions

Generate configurations at the module function boundary. Fault injection adds little here.

### activation-references — Check both directions of activation ordering

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Every activation entry passes exactly when all named predecessors and successors exist. |
| Invariant | `Always(per-entry verdicts equal graph membership for both edge directions)`. Every observation must agree. |
| Antithesis angle | Generate simultaneous removals, duplicates, self-edges and disconnected entries. |
| Why it matters | An ignored edge can let an integration run before its settings exist. [Evidence](properties/activation-references.md) |

**Open Questions:** None within this boundary.

### unit-relations — Recognize system-only target names

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | In the four explicitly checked unit families and seven relations, reject exactly the listed system-only targets. |
| Invariant | `Always(verdict = no prohibited token in any scalar or list entry)`. Every observation must agree. |
| Antithesis angle | Vary key, unit, target position, duplicates, empty fields and similarly named user targets. |
| Why it matters | Both missing a dependency and rejecting a legitimate user target break configuration. [Evidence](properties/unit-relations.md) |

**Open Questions:** None within this boundary.

### unit-whitespace — Preserve horizontal whitespace equivalence

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | A tab or mixed horizontal separators between the same relation tokens must not change the verdict. |
| Invariant | `Always(each serialized relation has the token model’s verdict)`. Every observation must agree. |
| Antithesis angle | Change serialization while keeping the unit graph fixed. |
| Why it matters | Editor formatting should not make a dependency invisible. [Evidence](properties/unit-whitespace.md) |

**Open Questions:** None within this boundary.

### unit-families — Apply the policy to sibling user units

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | A system-only ordering reference is rejected in every user unit family emitted by locked Home Manager. |
| Invariant | `Always(a prohibited After edge yields a failed verdict regardless of family)`. Every observation must agree. |
| Antithesis angle | Move a generated relation from a service into a target, slice, mount or automount. |
| Why it matters | A refactor should not silently lose the ordering check. [Evidence](properties/unit-families.md) |

**Open Questions:** None within this boundary.

### unit-directives — Apply the policy to equivalent dependency directives

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | System-only target references in user service dependency directives are rejected, including alternative directives accepted by systemd. |
| Invariant | `Always(a prohibited dependency yields a failing verdict independent of directive)`. Every observation must agree. |
| Antithesis angle | Keep service and target constant and change only the dependency key. |
| Why it matters | Aliases and other dependency directives should not silently opt out of the user-unit policy. [Evidence](properties/unit-directives.md) |

**Open Questions:** None within this boundary.

### launchd-program — Use the executable, not every argument

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Across all three launchd collections reject a direct mutable-profile program, taking Program before argv zero. |
| Invariant | `Always(per-job verdict agrees with the selected executable’s directory, not later arguments)`. Every observation must agree. |
| Antithesis angle | Vary Program presence, conflicting argv, absent or empty vectors and wrapped commands. |
| Why it matters | Blocking a wrapper or admitting a direct profile launch defeats the upgrade check. [Evidence](properties/launchd-program.md) |

**Open Questions:** None within this boundary.

### launchd-spelling — Recognize equivalent executable spellings

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Redundant interior slashes and dot components must not change the direct mutable-profile verdict. |
| Invariant | `Always(verdict equals the verdict required for the canonical executable)`. Every observation must agree. |
| Antithesis angle | Vary separators inside the fixed directory prefix before an upgrade. |
| Why it matters | Lexically different paths can launch the same program. [Evidence](properties/launchd-spelling.md) |

**Open Questions:** None within this boundary.

### live-file-source — Choose the correct file source

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Existing files and directories use the checkout link when configured and a snapshot path when null; missing repository paths fail in both modes. |
| Invariant | `Always(result = expected target and kind, or evaluation rejects an absent source)`. Every observation must agree. |
| Antithesis angle | Move the checkout, remove a tracked file or switch to the Linux configuration. |
| Why it matters | The wrong branch can make live edits disappear or break a checkout-free home. [Evidence](properties/live-file-source.md) |

**Open Questions:** None within this boundary.

### skill-directory-links — Preserve skill directory layout

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | Replaying a skill list produces exactly one nonrecursive directory source per distinct skill on either platform. |
| Invariant | `Always(relative Claude link map equals the platform skill root joined with each supplied name)`. Every observation must agree. |
| Antithesis angle | Permute, remove, duplicate and add skills between generations. |
| Why it matters | Identical contents with different link granularity can change collision handling. [Evidence](properties/skill-directory-links.md) |

**Open Questions:** None within this boundary.

### agent-log-set — Keep all enabled agent logs

| Field | Contract |
| --- | --- |
| Type | P1 · Safety |
| Property | The contribution to Mole’s whitelist contains exactly the distinct enabled stdout/stderr paths under the user’s Logs directory. |
| Invariant | `Always(lines as a multiset equal the expected distinct in-tree paths)`. Every observation must agree. |
| Antithesis angle | Add, disable or rename agents while sharing streams and mixing null or outside paths. |
| Why it matters | A cleaner can unlink a file still held open by an agent. [Evidence](properties/agent-log-set.md) |

**Open Questions:** None within this boundary.
