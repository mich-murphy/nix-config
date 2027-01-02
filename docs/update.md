# Update packages

This page explains how to update flake inputs, maintain patched packages, and
choose where to install packages. It also shows how to preview Homebrew
cleanup before you switch.

## Update dependencies

Run `nix flake update --refresh`, and review `flake.lock`. The lock file pins
inputs for the hosts and development shell, including the Nixpkgs revision
that supplies direnv and nix-direnv.

To run a one-off tool with the same Nixpkgs pin as the hooks, use
`nix shell --inputs-from . nixpkgs#TOOL`. Replace `TOOL` with the package name.
Keep the SHA-pinned Determinate Nix action in the
[GitHub Actions workflow](../.github/workflows/check.yml) on the same release
as the flake's Determinate input.

Keep [Determinate](https://github.com/DeterminateSystems/determinate#readme)
and [llm-agents](https://github.com/numtide/llm-agents.nix#binary-cache) on their
own locked Nixpkgs revisions. If you change those revisions, you change the
store paths that their caches serve. The `skills` flake owns Bombadil's
toolchain pins.

The flake pins the Pi CLI and `pi-extensions`, which includes
`@gotgenes/pi-subagents`. To update the extensions, run
`nix flake update pi-extensions`, and then switch. The configuration rejects a
Pi version that differs from the one `pi-extensions` tests against.

Nix doesn't lock Homebrew packages, App Store apps, marketplace plugins, or
versions in the live Neovim checkout.

## Update patched packages

The following table lists the patch locations, upstream versions, and checks
for each patched package:

| Package | Patch directory | Upstream base | Checks in the upstream checkout |
| --- | --- | --- | --- |
| JankyBorders | `overlays/patches/jankyborders` | `FelixKratz/JankyBorders` tag `v1.9.0` | Run `make`. |
| plannotator-tui | `overlays/patches/plannotator-tui` | `plannotator/plannotator-tui` tag `v0.27.1` | Run `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace`. |

Each patch contains one commit exported with `git format-patch`. The Nix
files list the patches in apply order. If a Nixpkgs update changes the
JankyBorders version, the assertion stops evaluation until you update the
override. The plannotator-tui package pins its own upstream version.
[Herdr Annotate](../pkgs/herdr-plugin-annotate/package.nix) must pin the
same version in `plannotator-tui.version`. Update its `rev` and `hash` together
with plannotator-tui.

Use the [patch property catalogue](../tests/patches.md) to compare behavior
before and after dropping or rebasing a patch.

- JankyBorders keeps the display geometry, backdrop tracking, sheet queries
  and strip painting in separate headers under `src/misc/`. Apply
  `border-strips.patch` last. The pixel tests compile the renderer just
  before that patch as their reference. Share paths and gradients within
  one redraw only. Don't cache window metadata between updates.
- Plannotator's `colour-roles` and `border-role` patches own the Markdown
  and border styles. The `review-syntax` and `grok-fixtures` patches fix
  independent upstream tests. Check each separately when updating.
- Plannotator 0.27.1 [optimizes for download size](https://github.com/plannotator/plannotator-tui/blob/v0.27.1/Cargo.toml#L55-L59).
  The Nix package uses [Cargo's release defaults](https://doc.rust-lang.org/1.100.1/cargo/reference/profiles.html#release)
  for LTO and codegen units. If upstream returns to those defaults, remove
  the overrides. Compare clean builds with `nix build --rebuild -L --no-link .#plannotator-tui`.
  Record both Cargo compile times, the installed size and snapshot timings;
  a cache hit isn't a build measurement.

When you update either package, follow these steps:

1. In a checkout of the new upstream release, apply the patches you still
   need in the order that the Nix file lists them. If a patch conflicts, fix
   the conflict, stage the changes with `git add`, and run `git am --continue`.
   If you still need all four JankyBorders patches, apply them with the
   following commands. Run them in Bash, not Fish:

   ```sh
   patches=~/dev/nix-config/overlays/patches/jankyborders
   for p in screen-corner-radii mission-control attached-sheets border-strips; do
     git am -3 "$patches/$p.patch"
   done
   ```

2. In this repository, delete the patch files that the release makes
   redundant, and remove their entries from the Nix file.
3. Run the upstream checks from the table, and then export each remaining
   patch commit. If you have all four JankyBorders commits at the tip of your
   branch, export the first one with the following command:

   ```sh
   git format-patch -1 HEAD~3 --stdout --no-signature > "$patches/screen-corner-radii.patch"
   ```

4. For JankyBorders, update the version in the assertion in
   [`overlays/modifications.nix`](../overlays/modifications.nix). For
   plannotator-tui, update `version`, `hash`, and `cargoHash` in its
   [package definition](../pkgs/plannotator-tui/package.nix). For each hash,
   use `lib.fakeHash`, build, and copy the hash that Nix reports. Use
   `patches` for source changes and `cargoPatches` for changes to `Cargo.lock`.
5. In this repository, verify the refreshed package with
   `nix build .#jankyborders` or `nix build .#plannotator-tui .#herdr-plugin-annotate`.

If upstream includes every fix, delete the patch directory. For JankyBorders,
also delete the overlay entry. For plannotator-tui, remove the `patches`
list from the package definition.

### Update the Bun override

Bun has no patches. `overlays/modifications.nix` pins Bun to 1.5.0,
ahead of nixpkgs. If Nixpkgs reaches 1.5.0 or later, the assertion stops evaluation.
Delete the override if you no longer need it. To pin a different release,
update `version`, the assertion's version threshold, and the hashes from
that release's `SHASUMS256.txt`.

### Remove the gfxstream override

`overlays/modifications.nix` carries the macOS build fix from
[nixpkgs#607718](https://github.com/NixOS/nixpkgs/pull/607718), which `snouty`
needs through Podman. When Nixpkgs includes the fix, the assertion stops
evaluation. Delete the override and this section.

## Choose where to install a package

Use the following table to choose where to declare a package:

| Location | What to put there |
| --- | --- |
| `environment.systemPackages` | Tools for every user, including `root`. Don't put app bundles here: they can cause the nix-darwin boot job to fail. |
| `home.packages` | Command-line tools that you need in any directory. |
| `programs.neovim.extraPackages` | Tools that only Neovim or Mason runs. |
| Homebrew | Closed-source Mac apps, apps that need system extensions or stable macOS permissions, and packages that nixpkgs doesn't provide. |
| A project's development shell | Tools for that project. |

## Preview what cleanup removes

On a switch, Homebrew Bundle uninstalls Homebrew packages that
[`modules/darwin/applications.nix`](../modules/darwin/applications.nix) doesn't
declare, including packages that you installed by hand. It doesn't
uninstall Mac App Store apps that you remove from `masApps`. See the
[nix-darwin Homebrew cleanup discussion](https://github.com/nix-darwin/nix-darwin/issues/1860).

If you're migrating from `thaw@beta`, run `brew uninstall --cask thaw@beta`
before switching, because the stable `thaw` cask conflicts with it.

Before you switch, run the following command to preview what Homebrew Bundle
removes. If both commands succeed and Homebrew lists nothing, it found nothing to remove:

```sh
nix eval --raw .#darwinConfigurations.mut1ny.config.homebrew.brewfile |
  HOMEBREW_NO_AUTO_UPDATE=1 brew bundle cleanup --file=-
```
