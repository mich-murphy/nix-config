# Nix configuration

This flake configures two hosts. [nix-darwin](https://github.com/nix-darwin/nix-darwin)
manages the Mac's system and apps.
[Home Manager](https://nix-community.github.io/home-manager/) manages the user
environment: inside the Mac configuration, and standalone on dev-01.

| Host | Machine | Flake output | Apply with |
| --- | --- | --- | --- |
| `mut1ny` | MacBook Pro, user `michael` | `darwinConfigurations.mut1ny` | `sudo darwin-rebuild switch --flake .` |
| `dev-01` | Ubuntu VM on Azure, Home Manager only | `homeConfigurations."dev@dev-01"` | the CI `deploy` job after each push to `main` |

## Repository layout

```text
flake.nix          inputs, mkDarwin, mkHome, deploy node, outputs
checks/            flake checks that test the evaluated configuration
hosts/<host>/      default.nix (nix-darwin, Macs only) and home.nix (host-only Home Manager)
modules/darwin/    nix-darwin modules for the Macs
modules/home/      Home Manager modules for every host
modules/home/mac/  Home Manager modules that only a Mac's home.nix imports
pkgs/<name>/       packages that nixpkgs lacks, added by overlays/additions.nix
overlays/          modifications.nix and patches/<package>/ for local overrides
config/            application files that modules link or read
```

Put a setting in the module for its concern, or in `hosts/<host>/` for one
host.

## Set up a new Mac

1. Install Nix with the [Determinate installer](https://docs.determinate.systems/).
2. Give the Nix daemon Full Disk Access. In **System Settings** >
   **Privacy & Security** > **Full Disk Access**, add
   `/usr/local/bin/determinate-nixd`. Then restart it:
   `sudo launchctl kickstart -k system/systems.determinate.nix-daemon`.
   Without this access, `nix store gc` fails with `Operation not permitted`.
3. Install [Homebrew](https://brew.sh/). nix-darwin installs the casks and App
   Store apps in `modules/darwin/applications.nix`, but not Homebrew itself.
4. Clone the repositories over HTTPS, because SSH works only after the first
   switch. Keep this repository at `~/dev/nix-config`, because the Mac links
   live files into it.

   ```sh
   git clone https://github.com/mich-murphy/nix-config.git ~/dev/nix-config
   git clone https://github.com/mich-murphy/neovim.git ~/.config/nvim
   ```

5. Sign in to the 1Password app and turn on **Settings** > **Developer** >
   **Use the SSH agent**. The agent needs these items:

   | 1Password item | Public key file | Used for |
   | --- | --- | --- |
   | `GitHub - mich-murphy` | `github.pub` | github.com, personal account |
   | `GitHub - BusinessCraft` | `github_bc.pub` | Git in `~/businesscraft/`, work account |
   | `docker-host` | `docker-host.pub` | `docker-host` on the tailnet |
   | `truenas` | `truenas.pub` | `truenas`, through `docker-host` |

   To add a key, add its public half to `onePasswordPublicKeys` in
   `modules/home/mac/ssh.nix` and name it in the host's entry.
6. Check the flake and run the first switch. Name the host, because the
   hostname matches only after this switch sets it.

   ```sh
   cd ~/dev/nix-config
   nix flake check --no-update-lock-file
   sudo nix run .#darwinConfigurations.mut1ny.config.system.build.darwin-rebuild -- switch --flake .#mut1ny
   ```

7. Log out and back in, so that macOS loads the new keyboard shortcuts.
8. Move the clones to SSH:

   ```sh
   git -C ~/dev/nix-config remote set-url origin git@github.com:mich-murphy/nix-config.git
   git -C ~/.config/nvim remote set-url origin git@github.com:mich-murphy/neovim.git
   ```

9. Open a new shell and install the commit hooks: `prek install`.
10. Install the herdr-splits plugin. Don't install Annotate with
    `herdr plugin install`: a switch links it, and Herdr refuses to install
    over the link.

    ```sh
    herdr plugin install -y lmilojevicc/herdr-splits.nvim --ref v0.5.4
    ```

If a switch stops with `Existing file ... would be clobbered`, move that file
aside and switch again.

## Set up dev-01

The machines repository's bootstrap owns everything outside `/home/dev`. On
dev-01:

1. Install Nix with flakes turned on.
2. Create the `dev` user with home `/home/dev`. Install Tailscale and run
   `tailscale set --ssh`. dev-01 accepts SSH only from the tailnet, and the
   tailnet policy decides who can log in.
3. Clone the Neovim repository to `~/.config/nvim`.
4. Create `~/.gitconfig-work`, the work Git identity that
   `hosts/dev-01/home.nix` includes. Create `~/businesscraft/.scratch`, which
   `TMPDIR` points to.
5. After the first deploy, run the `herdr plugin install` command from
   [Set up a new Mac](#set-up-a-new-mac).

### Deploy security

- dev-01 builds nothing (`remoteBuild = false`). `dev` isn't a trusted Nix
  user, so dev-01 accepts only signed paths. Two files set the keys it trusts:
  - `/etc/nix/nix.conf`, which Determinate's installer writes, trusts
    `cache.nixos.org` and FlakeHub Cache (`cache.flakehub.com-3` to `-10`).
  - `/etc/nix/nix.custom.conf`, which the machines repository owns, adds
    Numtide's key and `nix-config-1`, which CI signs `main` builds with.
- dev-01 isn't logged in to FlakeHub, so it downloads nothing from FlakeHub
  Cache itself. It still accepts a FlakeHub-signed path that deploy-rs copies
  to it.
- Anyone logged in as `dev` can still build and activate a profile on dev-01.
- The CI `deploy` job runs `.github/deploy-dev-01.sh fetch`, which checks every
  path's signature, then `activate`, which deploys only if the commit is still
  the tip of `main`.
- The job holds no SSH key. It joins the tailnet as an ephemeral `tag:ci` node
  through GitHub's OpenID Connect (OIDC) token and pins dev-01's host key. The
  tailnet policy in the `tailscale-acl` repository limits `tag:ci` to port 22
  and the `dev` user. Tailscale SSH ignores `authorized_keys`.

Create the runner's Tailscale workload identity under **Trust credentials** > **OpenID Connect**:

| Field | Value |
| --- | --- |
| Issuer | GitHub |
| Subject | `repo:mich-murphy/nix-config:environment:dev-01` |
| Scope | `auth_keys`, write |
| Tag | `tag:ci` |

Store its client ID as the `TS_DEPLOY_CLIENT_ID` variable of the `dev-01`
environment, which only `main` can use.

### Hand off an existing dev-01 profile

Do this **before the first deploy** of the [driver 1 wrapper](modules/home/deploy.nix).
New installations need no handoff. deploy-rs selects `home`; Home Manager
links its files without selecting a second profile. Don't run a separate
`home-manager switch` on this host.

1. Pause deployments and stop settings writers. As `dev`, inspect the active
   selectors, generation links and Home Manager's record of linked files:

   ```sh
   state=${XDG_STATE_HOME:-$HOME/.local/state}
   for dir in "$state/nix/profiles" "$state/home-manager/profiles" \
     "${NIX_STATE_DIR:-/nix/var/nix}/profiles/per-user/$USER"; do
     if [ -d "$dir" ]; then
       ls -ld "$dir"/home*
       for p in "$dir/home" "$dir/home-manager"; do
         if [ -L "$p" ]; then
           nix-env -p "$p" --list-generations
           readlink -e "$p/activate"
         fi
       done
     fi
   done
   readlink -e "$state/home-manager/gcroots/current-home/activate"
   ```

2. Stop if a link is dangling, selectors are ambiguous, activation scripts
   disagree, or anything still depends on `home-manager`. Check shell scripts,
   services and recovery jobs. Record the exact link targets and retain the
   old generation. The wrapper refuses an existing `home-manager` selector,
   including a dangling link, in any of those three directories.
3. Once audited, rename **only** the `home-manager` selector to an unused
   name in the same directory. Keep `home`, numbered links and GC roots
   intact. To cancel before deploying, rename it back if the original name
   is still free. Don't overwrite another link.
4. After deployment, verify `home/activate` and `current-home/activate`
   resolve to the same script, the revision and skills match, and there is
   no second selector. A rollback into an old generation runs its old
   wrapper, which can recreate `home-manager` and merge Codex settings again.
   Repeat the audit before retrying.

The wrapper records the linked generation after `linkGeneration` so that
Home Manager can remove rejected links on rollback. This marker alone doesn't
prove activation succeeded. Check the deploy result and files too, especially
if linking or updating the marker itself failed.

### Deploy from dev-01 when CI is down

The Mac can't evaluate dev-01, because Bombadil's build reads files it builds
during evaluation. If GitHub Actions is down, SSH to dev-01, check out a `main`
commit, and run:

```sh
profile=$(nix build --no-link --print-out-paths .#deploy.nodes.dev-01.profiles.home.path)
nix-env -p ~/.local/state/nix/profiles/home --set "$profile"
PROFILE=~/.local/state/nix/profiles/home ~/.local/state/nix/profiles/home/deploy-rs-activate
```

This skips three things the `deploy` job does:

- dev-01 doesn't check CI's signatures, because it builds the profile itself.
- dev-01 can't reach CI's cache, so it builds anything that cache.nixos.org and
  cache.numtide.com don't have.
- Nothing rolls back a failed activation. To go back one generation, run
  `nix-env -p ~/.local/state/nix/profiles/home --rollback`, then the last
  command again.

## Make a change

1. Run the [checks](#checks).
2. Commit. Otherwise the recorded revision ends in `-dirty`.
3. Run `sudo darwin-rebuild switch --flake .`. If the switch changes the
   substituters or keys in `modules/darwin/nix.nix`, restart the daemon with
   `sudo launchctl kickstart -k system/systems.determinate.nix-daemon`.
4. Merge to `main`. CI deploys dev-01.

If the deploy fails, rerun the latest run's failed jobs with
`gh run rerun <run-id> --failed`. An older run deploys nothing after `main`
moves on.

To see which revision each host runs:

| Host | Command |
| --- | --- |
| Mac | `darwin-version --configuration-revision` |
| dev-01 | `ssh dev-01 cat .local/state/nix-config/revision` |

### Roll back

- On the Mac, run `sudo darwin-rebuild switch --rollback`.
- On dev-01, deploy-rs rolls back by itself if activation fails or isn't
  confirmed within 30 seconds. To undo a deploy that succeeded, revert the
  commit on `main`. If CI is down,
  [deploy an earlier `main` commit from dev-01](#deploy-from-dev-01-when-ci-is-down).
  The `deploy` job refuses a commit that CI never built.

## Checks

```sh
nix develop --command prek run --all-files
nix flake check --no-update-lock-file
```

On pull requests, `check` runs the hooks and `tests/ci.test.js`. Each native
`build` job runs `nix flake check` with the committed lock. Pushes to `main`
also sign, cache and deploy dev-01. The deploy waits for the Linux build only,
so dev-01 can run a commit whose Mac build fails. Pull requests from forks run
on GitHub's runners, without Namespace's cache. The Mac never builds Linux. Don't use `--no-build`
for Linux: Bombadil reads files it builds during evaluation.

## Update dependencies

Run `nix flake update --refresh` and review `flake.lock`. It pins the host
packages, development shell, direnv and nix-direnv. Use
`nix shell --inputs-from . nixpkgs#<tool>` for one-off commands, as the
hooks do. Keep the SHA-pinned Determinate Nix action in
`.github/workflows/check.yml` on the same release as the flake.

Keep [Determinate](https://github.com/DeterminateSystems/determinate#readme)
and [llm-agents](https://github.com/numtide/llm-agents.nix#binary-cache)
on their own locked Nixpkgs revisions. Changing them changes the store paths
their caches serve. The skills flake owns Bombadil's toolchain pins.

Nix pins the Pi CLI and `pi-extensions`, which includes `@gotgenes/pi-subagents`.
Update the extensions with `nix flake update pi-extensions`, then switch. The
build stops if the locked Pi isn't the version `pi-extensions` was tested with.
Homebrew, App Store apps, marketplace plugins and the live Neovim checkout
aren't locked by Nix.

## Live configuration

Some files are
[out-of-store links](https://nix-community.github.io/home-manager/usage/dotfiles.html)
into a working copy, so an edit applies without a switch.

| File | Mac | dev-01 | Edit it |
| --- | --- | --- | --- |
| Ghostty, Karabiner, Rex, skhd, llama-server presets | link into the checkout | not installed | in `config/` |
| Herdr, `AGENTS.md` | link into the checkout | read-only | in `config/`, then deploy |
| Neovim | clone at `~/.config/nvim` | clone at `~/.config/nvim` | in that clone; `git pull` on dev-01 |
| Claude Code and Pi settings | regular files | regular files | keys declared in `modules/home/agents.nix` in Nix, others in the app |
| Codex settings | user-owned | user-owned | edit `~/.codex/config.toml` in the app or by hand |

- Stop settings writers before switching or deploying. A switch resets declared
  Claude Code and Pi keys. It also deletes keys that the last switch declared
  and this one doesn't, unless the app has changed their value. If it reports
  `changed during activation`, check the saved data before retrying. A late
  save can be lost even on success.
- The packaged `codex` passes `-c check_for_update_on_startup=false`. It
  overrides the file for that invocation, not other installations. Check
  `command -v codex` if another binary takes precedence. Home Manager
  leaves any old value in the file; integration tools can still edit it.
- In a module, `config.lib.nixConfig.file "<path>"` picks the live link or the
  store copy. If the Mac's checkout moves, set `nixConfig.checkout`.
- Herdr uses Ctrl+A, and Rex uses Ctrl+Cmd+A so Herdr receives Ctrl+A
  inside Rex. To reload either configuration, press its prefix, then Shift+R.
- A switch removes any Dock icon that `modules/darwin/system.nix` doesn't
  declare.
- To try a JankyBorders value without a switch, run `borders <option>=<value>`.
- Skills, the Comment Sicko agent, the Pi audit prompt and Bombadil come from
  the `skills` input, which installs them with its own Home Manager module.
  Update with `nix flake update skills`. To try a local edit
  first, switch with `--override-input skills path:$HOME/dev/skills`.

### Audit properties in Pi

Run `/property-test-audit` for the repository or narrow the scope with
`/property-test-audit push-to-main checks`. Pi expands the template from
`~/dev/skills/prompts/property-test-audit.md` into a request for local tests and
fault reports, not fixes or hosted runs. It doesn't restrict tool permissions.
Run `/reload` in sessions open during a switch.

### Windows and desktops

- Key bindings are in `config/skhd/skhdrc`, `config/rex/init.lua` and
  `config/herdr/config.toml`.
- skhd is [skhd.zig](https://github.com/jackielii/skhd.zig), from
  `pkgs/skhd-zig`. Its Homebrew cask stops the agent on every upgrade. Home
  Manager runs the agent, so don't run `skhd --start-service`, which registers
  a second one. If hotkeys stop, turn on skhd in **System Settings** >
  **Privacy & Security** > **Device Control and Data Access**.
- Docked, the external display has desktops 1 to 5, and the laptop display has
  one desktop for Teams and Slack. Undocked, the laptop has desktops 1 to 5,
  and Teams and Slack go to desktop 3. Set the desktop counts in Mission
  Control, because yabai can't add desktops while System Integrity Protection
  (SIP) is on.
- If a window doesn't move, restart yabai with
  `launchctl kickstart -k gui/$(id -u)/org.nixos.yabai`.
- On macOS 27, Ctrl+3 and higher stop switching desktops after a display
  change until the Dock restarts. yabai restarts the Dock 2 seconds after each
  change. To restart it by hand, press Shift+Alt+D.

### Logs

| Service | Log |
| --- | --- |
| yabai | `/tmp/yabai_<user>.err.log` |
| skhd | `~/Library/Logs/skhd.log` |
| JankyBorders | `~/Library/Logs/borders/` |
| Moshi | `~/Library/Logs/moshi-hook.log` |
| llama-server | `~/Library/Logs/llama-server.log` |
| nixcache | `~/Library/Logs/nixcache.log` |
| herdr-load | `~/Library/Logs/herdr-load.log` |

`mo clean` deletes everything in `~/Library/Logs`, including a log that a
running agent still has open. `modules/home/mac/mole.nix` adds each launchd
agent's log to Mole's whitelist, so a new agent's log is protected without
another edit. Because Nix manages the whitelist, edit that module instead of
running `mo clean --whitelist`.

## Choose where a package goes

| Put it in | When it's |
| --- | --- |
| `environment.systemPackages` | a tool for every user, `root` included; not an app bundle, because nix-darwin's boot job fails on one |
| `home.packages` | a command-line tool for any directory |
| `programs.neovim.extraPackages` | a tool that only Neovim or Mason runs |
| Homebrew | a closed-source Mac app, an app that needs system extensions or stable macOS permissions, or something that nixpkgs lacks |
| a project's development shell | that project's toolchain |

### Preview what cleanup removes

Each switch uninstalls any Homebrew package or App Store app that
`modules/darwin/applications.nix` doesn't declare, including apps that you
installed by hand
([nix-darwin issue 1860](https://github.com/nix-darwin/nix-darwin/issues/1860)).
Before a switch, list what it removes. No output means it removes nothing.
If migrating from `thaw@beta`, run `brew uninstall --cask thaw@beta` before
switching: the stable `thaw` cask conflicts with it.

```sh
nix eval --raw .#darwinConfigurations.mut1ny.config.homebrew.brewfile |
  HOMEBREW_NO_AUTO_UPDATE=1 brew bundle cleanup --file=-
```

## Update patched packages

| Package | Patch directory | Upstream base | Build after refresh |
| --- | --- | --- | --- |
| JankyBorders | `overlays/patches/jankyborders` | tag `v1.9.0` of `FelixKratz/JankyBorders` | `make`, then `nix build .#jankyborders` |
| plannotator-tui | `overlays/patches/plannotator-tui` | tag `v0.24.0` of `plannotator/plannotator-tui` | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, then `nix build .#plannotator-tui` |

Each patch is one `git format-patch` commit, listed in apply order in the Nix
file.

When an update bumps a patched package, evaluation stops at the version
assertion. To refresh the patches:

1. In a checkout of the new upstream release, apply the patches in order. On a
   conflict, fix it, run `git add` and run `git am --continue`.

   ```sh
   patches=~/dev/nix-config/overlays/patches/jankyborders
   for p in screen-corner-radii mission-control attached-sheets border-strips; do
     git am -3 "$patches/$p.patch"
   done
   ```

2. Delete each patch that the release makes redundant, from the directory and
   from the list in the Nix file.
3. Run the build step from the table, then export each commit.

   ```sh
   git format-patch -1 HEAD~3 --stdout --no-signature > "$patches/screen-corner-radii.patch"
   ```

4. Update the version in the assertion. For plannotator-tui, also update
   `version`, `hash` and `cargoHash`: build once with `lib.fakeHash` for each,
   and copy the hash that Nix reports. Its patches are `cargoPatches`, because
   `mermaid-diagrams.patch` changes `Cargo.lock`.

Once upstream has every fix, delete the overlay entry and the patch directory.

Bun has no patches. `overlays/modifications.nix` raises it to 1.5.0, which the
BusinessCraft repository requires, until nixpkgs catches up. Evaluation then
stops at its assertion: delete the entry. To pin another release, change
`version` and the hashes to match that release's `SHASUMS256.txt`.

## Services

### Moshi

Moshi runs as a user service on every host. To update `pkgs/moshi-hook`,
change `version` and both hashes to match Moshi's
[Homebrew formula](https://github.com/rjyo/homebrew-moshi/blob/main/Formula/moshi-hook.rb).
Don't change the paths that the agent hooks run:
`~/Applications/Home Manager Apps/MoshiHook.app` on the Mac and
`~/.local/libexec/moshi-hook` on Linux.

### Local models

`hosts/mut1ny/llama.nix` runs the llama.cpp router on `127.0.0.1:9931` at
login. Presets are in `config/llama/models.ini`, with model paths relative to
`~/models`. To restart the router, run
`launchctl kickstart -k gui/$(id -u)/org.nix-community.home.llama-server`.

Nix doesn't manage the model files. To fetch them on a new Mac:

```sh
hf=https://huggingface.co/unsloth
fetch() { curl -fL --create-dirs -C - -o ~/models/$1 "$hf/$2?download=true"; }
fetch qwen3.6-35b-a3b/Qwen3.6-35B-A3B-UD-Q5_K_XL.gguf Qwen3.6-35B-A3B-MTP-GGUF/resolve/main/Qwen3.6-35B-A3B-UD-Q5_K_XL.gguf
fetch qwen3.6-35b-a3b/mmproj-F16.gguf Qwen3.6-35B-A3B-MTP-GGUF/resolve/main/mmproj-F16.gguf
base=https://huggingface.co/ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF/resolve/ed59f92082b1e93c0e96d60a8b11aab089b52f09/IQ3_XXS
for shard in 00001 00002; do
  file=Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-$shard-of-00002.gguf
  curl -fL --retry 3 --create-dirs -C - -o ~/models/qwen3.8-flash-next/$file "$base/$file"
done
curl -fsS 'http://127.0.0.1:9931/models?reload=1' >/dev/null
```

## Build Docker images on dev-01

`hosts/dev-01/namespace.nix` adds `ns-buildx`, which runs `nsc docker buildx`
with a token that can use only Namespace's Docker builders. dev-01 has no
`nsc login`, so it can't write to Namespace's caches. As a workspace
administrator, create the token on the Mac and copy it to dev-01:

```sh
umask 077
tmp=$(mktemp -d)
nsc token create --name dev-01-docker-builder --expires_in 8760h \
  --grant '{"resource_type":"builder","resource_id":"*","actions":["ensure","access"]}' \
  --grant '{"resource_type":"tenant","resource_id":"*","actions":["get"]}' \
  --token_file "$tmp/builder.json"
ssh dev-01 'umask 077; mkdir -p ~/.config/namespace'
scp "$tmp/builder.json" dev-01:.config/namespace/builder.json
rm -rf "$tmp"
```

On dev-01, run `ns-buildx` to register the `nsc-remote` builder, then build
with `docker buildx build --builder nsc-remote`.

## Renew the cache session

The Mac reads CI's builds through nixcache, a launchd agent on
`127.0.0.1:18765` that uses your `nsc login` session. The session expires
after about a month. Check it with `nsc auth check-login`, and renew it with
`nsc login`.
