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
flake.nix          inputs, mkDarwin, mkHome, deploy node, checks
hosts/<host>/      default.nix (nix-darwin, Macs only) and home.nix (host-only Home Manager)
modules/darwin/    nix-darwin modules for the Macs
modules/home/      Home Manager modules for every host
modules/home/mac/  Home Manager modules that only a Mac's home.nix imports
pkgs/<name>/       packages that nixpkgs lacks, added by overlays/additions.nix
overlays/          modifications.nix patches Pi and JankyBorders from patches/<package>/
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
   git clone https://github.com/mich-murphy/skills.git ~/dev/skills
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
   nix flake check --no-write-lock-file
   sudo nix run nix-darwin/master#darwin-rebuild -- switch --flake .#mut1ny
   ```

7. Log out and back in, so that macOS loads the new keyboard shortcuts.
8. Move the clones to SSH:

   ```sh
   git -C ~/dev/nix-config remote set-url origin git@github.com:mich-murphy/nix-config.git
   git -C ~/dev/skills remote set-url origin git@github.com:mich-murphy/skills.git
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
3. Clone the skills and Neovim repositories to `~/dev/skills` and
   `~/.config/nvim`.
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

### Deploy from your laptop

If CI is down, check out a `main` commit whose `build` run finished, then run
the following commands. `copy-sigs` adds CI's signatures to the small files that
the Mac builds itself.

```sh
profile=$(nix eval --raw .#deploy.nodes.dev-01.profiles.home.path)
nix build --no-link --max-jobs 0 --option always-allow-substitutes true "$profile"
nix store copy-sigs --recursive --substituter http://127.0.0.1:18765 \
  --substituter https://cache.nixos.org --substituter https://cache.numtide.com "$profile"
deploy --skip-checks .#dev-01 -- --max-jobs 0
```

## Make a change

1. Run `prek run --all-files` and `nix flake check`. See [Checks](#checks).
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
  [deploy an earlier `main` commit from your laptop](#deploy-from-your-laptop).
  dev-01 refuses a commit that CI never built.

## Checks

`prek run --all-files` runs nixfmt, nixf-diagnose, the ast-grep no-comments
rules and their tests, markdownlint, Vale, zizmor, and file hygiene hooks.
`nix flake check` builds the checks for the current system. The Mac never
builds Linux.

| Check | Verifies |
| --- | --- |
| `mut1ny-system` | the Mac builds, with its Home Manager generation |
| `mut1ny-links`, `dev-01-links` | each live link points at a file in this repository or the skills clone |
| `mut1ny-github-accounts` | `ssh -G` picks the right account's key for each GitHub host |
| `deploy-schema`, `deploy-activate` | deploy-rs accepts the dev-01 node |
| `dev-01-deploy-profile` | the profile that deploy-rs copies builds, so CI signs it |
| `moshi-hook-version`, `plannotator-tui-version`, `namespace-devbox-version` | each package builds and reports its version |

On a pull request, CI runs the commit hooks, evaluates every host, and builds
the Linux checks. On a push to `main`, CI builds every check on macOS and
Linux, signs and caches it, then deploys dev-01.

## Live configuration

Some files are
[out-of-store links](https://nix-community.github.io/home-manager/usage/dotfiles.html)
into a working copy, so an edit applies without a switch.

| File | Mac | dev-01 | Edit it |
| --- | --- | --- | --- |
| Ghostty, Karabiner, Rex, skhd, llama-server presets | link into the checkout | not installed | in `config/` |
| Herdr, `AGENTS.md` | link into the checkout | read-only | in `config/`, then deploy |
| Skills | link into `~/dev/skills` | link into `~/dev/skills` | in that clone; `git pull` on dev-01 |
| Neovim | clone at `~/.config/nvim` | clone at `~/.config/nvim` | in that clone; `git pull` on dev-01 |
| Claude Code, Codex, and Pi settings | regular files | regular files | keys declared in `modules/home/agents.nix` in Nix, others in the app |

- A switch resets a declared setting that you changed in the app. Change it in
  Nix instead. If a switch stops with `changed during activation`, an agent
  saved its settings at that moment. Switch again.
- In a module, `config.lib.nixConfig.file "<path>"` picks the live link or the
  store copy. If the Mac's checkout moves, set `nixConfig.checkout`.
- To reload the Herdr or Rex configuration, press Ctrl+A, then Shift+R.
- A switch removes any Dock icon that `modules/darwin/system.nix` doesn't
  declare.
- To try a JankyBorders value without a switch, run `borders <option>=<value>`.

### Windows and desktops

- Key bindings are in `config/skhd/skhdrc`, `config/rex/init.lua` and
  `config/herdr/config.toml`.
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
| skhd | `~/Library/Logs/skhd/skhd.err.log` |
| JankyBorders | `~/Library/Logs/borders/` |
| Moshi | `~/Library/Logs/moshi-hook.log` |
| llama-server | `~/Library/Logs/llama-server.log` |
| nixcache | `~/Library/Logs/nixcache.log` |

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

```sh
nix eval --raw .#darwinConfigurations.mut1ny.config.homebrew.brewfile |
  HOMEBREW_NO_AUTO_UPDATE=1 brew bundle cleanup --file=-
```

## Update patched packages

| Package | Patch directory | Upstream base | Build after refresh |
| --- | --- | --- | --- |
| JankyBorders | `overlays/patches/jankyborders` | tag `v1.9.0` of `FelixKratz/JankyBorders` | `make`, then `nix build .#jankyborders` |
| Pi | `overlays/patches/pi` | `@earendil-works/pi-coding-agent` 1.9.0 from `npm pack`, committed as a base | `nix build .#pi` |
| plannotator-tui | `overlays/patches/plannotator-tui` | tag `v0.21.1` of `plannotator/plannotator-tui` | `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, then `nix build .#plannotator-tui` |

Each patch is one `git format-patch` commit, listed in apply order in the Nix
file. `oauth-expiry.patch` ports
[zhiwuyazhe-fjr/pi@76acc1f](https://github.com/zhiwuyazhe-fjr/pi/commit/76acc1f4012f8889a85da17217f3079ab4c7807f)
for [Pi issue 12588](https://github.com/earendil-works/pi/issues/12588).

When an update bumps a patched package, evaluation stops at the version
assertion. To refresh the patches:

1. In a checkout of the new upstream release, apply the patches in order. On a
   conflict, fix it, run `git add` and run `git am --continue`.

   ```sh
   patches=~/dev/nix-config/overlays/patches/jankyborders
   for p in screen-corner-radii mission-control attached-sheets; do
     git am -3 "$patches/$p.patch"
   done
   ```

2. Delete each patch that the release makes redundant, from the directory and
   from the list in the Nix file.
3. Run the build step from the table, then export each commit.

   ```sh
   git format-patch -1 HEAD~2 --stdout --no-signature > "$patches/screen-corner-radii.patch"
   ```

4. Update the version in the assertion. For plannotator-tui, also update
   `version`, `hash` and `cargoHash`: build once with `lib.fakeHash` for each,
   and copy the hash that Nix reports. Its patches are `cargoPatches`, because
   `mermaid-diagrams.patch` changes `Cargo.lock`.

Once upstream has every fix, delete the overlay entry and the patch directory.
For Pi, also set `programs.pi-coding-agent.package` in `modules/home/agents.nix`
back to `agentPkgs.pi`.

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
