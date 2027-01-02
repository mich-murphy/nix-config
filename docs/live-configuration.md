# Live configuration

This page explains which files you can edit without a switch and which
settings Nix manages. It also shows how to reload configuration and audit
properties in Pi.

## Choose where to edit a setting

On the Mac, some configuration files are
[out-of-store links](https://nix-community.github.io/home-manager/usage/dotfiles.html)
into your checkout. You don't need to switch after editing a linked file.
Use the following table to find where to make each edit:

| File | Mac | `dev-01` | Where to edit |
| --- | --- | --- | --- |
| Ghostty, Karabiner, Rex, skhd, and llama-server presets | Link into the checkout | Not installed | Edit the files in `config/`. |
| Herdr and `AGENTS.md` | Link into the checkout | Read-only store copy | Edit the files in `config/`. Deploy to apply the changes on `dev-01`. |
| Neovim | Clone at `~/.config/nvim` | Clone at `~/.config/nvim` | Edit in the Neovim clone. Run `git pull` on `dev-01` to update that clone. |
| Claude Code and Pi settings | Regular files | Regular files | Edit declared keys in [`modules/home/agents.nix`](../modules/home/agents.nix). Edit other keys in the app. |
| Codex settings | You own the file | You own the file | Edit `~/.codex/config.toml` in the app or by hand. |

In a Nix module, use `config.lib.nixConfig.file "RELATIVE_PATH"` to select the
live link or the store copy. Replace `RELATIVE_PATH` with a path relative to
the repository root. If you move the Mac checkout, set `nixConfig.checkout`
to its new absolute path.

## Protect settings during activation

Activation merges the declared Claude Code and Pi settings into the existing files.
Removing a key from Nix doesn't delete it from the file. To retire a key,
remove it from Nix, switch, then delete it from the live file. Check Pi's
package list too: Home Manager keeps packages that Nix stops declaring.
Rolling back reapplies the earlier declarations, not an earlier file snapshot.

If activation reports `changed during activation`, check the saved data before
you retry. An app can lose a late save even if activation succeeds.

The packaged `codex` passes `-c check_for_update_on_startup=false`. The flag
only overrides the file for that invocation. It doesn't affect other Codex
installations, and Home Manager leaves any old value in the file. Integration
tools can still edit the file. If you suspect another binary takes precedence,
check `command -v codex`.

## Reload or preview Mac settings

Herdr uses Ctrl+A, and Rex uses Ctrl+Cmd+A so that Herdr receives Ctrl+A
inside Rex. To reload either configuration, press its prefix, then Shift+R.

A switch replaces the Dock's pinned items with the entries in
[`modules/darwin/system.nix`](../modules/darwin/system.nix).

To try a JankyBorders setting without a switch, run `borders OPTION=VALUE`.
Replace `OPTION` with the setting name and `VALUE` with the value to try.

## Update or try shared skills

The `skills` input supplies the skills, the Comment Sicko agent, the Pi audit
prompt, and Bombadil. This input installs them with its Home Manager module.
To update the input, run `nix flake update skills`. If you want to try a local
edit first, switch with `--override-input skills path:$HOME/dev/skills`.

## Audit properties in Pi

Run `/property-test-audit` to audit the repository. To narrow the scope, use a
command such as `/property-test-audit push-to-main checks`. Pi expands the
installed `property-test-audit.md` prompt, whose source is under `prompts/`
in the skills repository (`~/dev/skills` if you use the local override).
The prompt requests local tests and fault reports, not fixes or hosted runs.
It doesn't restrict tool permissions. If a Pi session stays open during a
switch, run `/reload` in that session afterward.
