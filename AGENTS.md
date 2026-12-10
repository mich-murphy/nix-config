# Agent notes

- With each Pi update, check whether `overlays/patches/pi/oauth-expiry.patch` is still needed. It is, until a Pi release fixes [issue 12588](https://github.com/earendil-works/pi/issues/12588) and llm-agents.nix ships it. Then remove it as described in [Update patched packages](README.md#update-patched-packages), and delete this note. If it's the last note, delete this file.
