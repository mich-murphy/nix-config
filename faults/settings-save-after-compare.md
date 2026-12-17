# Activation can overwrite a concurrent settings save and report success

**Open for Claude Code and Pi.** Stop writers before activation, as [Home Manager recommends](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/lib/generators.nix#L981-L995). Codex now receives its update preference via the packaged CLI instead of an activation merge. This removes that writer, not integration tools or old generations. The original three-application reproduction follows.

**Impact:** An application-owned key can be lost even though the merge reports no conflict. This concerns the pinned upstream merger used by [the mutable settings declarations](../modules/home/agents.nix), not a production incident.

## Reproduce

With the [local prerequisites](../tests/README.md), run:

```sh
cd tests
node --test --test-name-pattern='^settings-save-' activation.test.js
```

The [fixture](../tests/activation.nix) runs the real comparison and preserves its exit status. A test wrapper atomically moves an application save into place immediately **before** or **after** that comparison. This forces a specific ordering; it does not estimate how often an application will hit the window.

**Expected:** Preserve the new application-owned key or stop without replacing the newer file.

**Observed:** The minimized Pi case replaced a mode `0600` file with another `0600` file containing the key `"app":"0"` after comparison. The save ran, activation exited 0 and the key was missing. Independent replays also lost a same-mode edit for Claude Code and Codex. A save before comparison triggered `changed during activation` and preserved the edit. A control changing the mode from `0600` to `0644` was also detected, which explains why testing only a default-mode replacement missed the race.

## Mechanism

[Home Manager’s merger](https://github.com/nix-community/home-manager/blob/e07373d2912055ee814b53067971ab098ac153d6/modules/lib/generators.nix#L1230-L1263) compares the original snapshot with the live file, checks permissions, then replaces it with a candidate built from the snapshot. The second file can have different contents but the same mode. The final rename is atomic; the combination of comparison and replacement is not.
