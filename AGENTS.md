# Agent notes

- On or after 2026-12-08, check whether each patch in `overlays/patches/pi/` is still needed:
  - `oauth-expiry.patch`: until a Pi release fixes [issue 12588](https://github.com/earendil-works/pi/issues/12588) and llm-agents.nix ships it.
  - `codemode-discovery.patch`: a local patch, until Pi's `describeGlobals` in `packages/coding-agent/src/extensions/codemode/tool.ts` gives the result shapes of `ALL_TOOLS` and `describeTool()`.
- Remove each patch that's no longer needed, as described in [Update patched packages](README.md#update-patched-packages). Once both are gone, delete this note. If it's the last note, delete this file.
