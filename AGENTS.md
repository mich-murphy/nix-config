# Agent notes

- On or after 2026-12-11, check whether `packages/pi/hashes.json` on the `main` branch of [llm-agents.nix](https://github.com/numtide/llm-agents.nix) has Pi 1.9.0. If it does:
  1. Run `nix flake update llm-agents`.
  2. In `overlays/modifications.nix`, delete the temporary 1.9.0 build (the `version` and `src` bindings, and the `version`, `src` and `npmDeps` overrides), and change the version in the assertion to `"1.9.0"`.
  3. Delete `overlays/pi/package-lock.json` and the paragraph about it in [Update patched packages](README.md#update-patched-packages).
  4. Run `nix build .#pi` and check that `result/bin/pi --version` prints `1.9.0`.
  5. Delete this note.
- With each Pi update, check whether `overlays/patches/pi/oauth-expiry.patch` is still needed. It is, until a Pi release fixes [issue 12588](https://github.com/earendil-works/pi/issues/12588) and llm-agents.nix ships it. Then remove it as described in [Update patched packages](README.md#update-patched-packages), and delete this note. If it's the last note, delete this file.
