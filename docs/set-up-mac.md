# Set up a Mac

This page explains how to set up a Mac from this repository, apply its first
configuration, and renew access to the build cache. The flake output
`darwinConfigurations.mut1ny` uses nix-darwin for the system and apps and
includes Home Manager for the user environment.

## Apply the first configuration

The configuration expects an Apple Silicon Mac, and the account name in
[`hosts/mut1ny/default.nix`](../hosts/mut1ny/default.nix) with user ID 501. On a
new Mac, follow these steps:

1. Install Nix with the [Determinate installer](https://docs.determinate.systems/).
2. Give the Nix daemon Full Disk Access. In **System Settings** >
   **Privacy & Security** > **Full Disk Access**, add
   `/usr/local/bin/determinate-nixd`. Then restart it with
   `sudo launchctl kickstart -k system/systems.determinate.nix-daemon`.
   Without this access, `nix store gc` fails with `Operation not permitted`.
3. Install [Homebrew](https://brew.sh/). nix-darwin installs the casks and App
   Store apps in `modules/darwin/applications.nix`, but not Homebrew itself.
   Sign in to the App Store too, because the first switch installs apps from it.
4. The first switch installs this repository's SSH configuration. Before that
   switch, clone over HTTPS. Keep the configuration checkout at
   `~/dev/nix-config` so the live links resolve. Run the following commands:

   ```sh
   git clone https://github.com/mich-murphy/nix-config.git ~/dev/nix-config
   git clone https://github.com/mich-murphy/neovim.git ~/.config/nvim
   ```

5. The first switch sets the hostname to `mut1ny`. Before that switch, name
   the host explicitly in the flake reference. A switch also uninstalls Homebrew
   packages that this repository doesn't declare. If you already use Homebrew on
   this Mac, [preview what cleanup removes](update.md#preview-what-cleanup-removes)
   first. To check the flake and switch, run the following commands:

   ```sh
   cd ~/dev/nix-config
   nix flake check --no-update-lock-file
   sudo nix run .#darwinConfigurations.mut1ny.config.system.build.darwin-rebuild -- switch --flake .#mut1ny
   ```

6. Log out and back in so that macOS loads the new keyboard shortcuts.
7. The first switch installs 1Password. Sign in to the app, and turn on
   **Settings** > **Developer** > **Use the SSH agent**. The following table
   lists the main items that the agent needs:

   | 1Password item | Public key file | Used for |
   | --- | --- | --- |
   | `GitHub - mich-murphy` | `github.pub` | github.com, personal account |
   | `docker-host` | `docker-host.pub` | `docker-host` on the tailnet |
   | `truenas` | `truenas.pub` | `truenas`, through `docker-host` |

   For the full list, see `onePasswordPublicKeys` in
   [`modules/home/mac/ssh.nix`](../modules/home/mac/ssh.nix). To add another
   identity, add its public key to that list, and reference the public key file
   in the SSH host entry.
8. To use SSH for both clones, run the following commands:

   ```sh
   git -C ~/dev/nix-config remote set-url origin git@github.com:mich-murphy/nix-config.git
   git -C ~/.config/nvim remote set-url origin git@github.com:mich-murphy/neovim.git
   ```

9. To install the commit hooks, open a new shell and run
   `cd ~/dev/nix-config && prek install`.
10. [Install the herdr-splits plugin](#install-the-herdr-splits-plugin).

If a switch stops with `Existing file ... would be clobbered`, move the file
aside and switch again.

## Restart the Nix daemon

If a switch changes the substituters or trusted keys in
[`modules/darwin/nix.nix`](../modules/darwin/nix.nix), restart the daemon with
`sudo launchctl kickstart -k system/systems.determinate.nix-daemon`.

## Install the herdr-splits plugin

A switch links Annotate, and Herdr refuses to install over the link. Don't
use `herdr plugin install` to install Annotate. To install herdr-splits, run
the following command:

```sh
herdr plugin install -y lmilojevicc/herdr-splits.nvim --ref v0.5.4
```

## Renew the cache session

The Mac uses nixcache to read CI's builds. The launchd agent listens on
`127.0.0.1:18765` and uses your `nsc login` session, which expires after about
a month. When it expires, Nix reports `HTTP error 502` and
`blob cache unavailable`. To renew the session, log in and restart the agent,
which otherwise keeps using the expired session:

```sh
nsc login
launchctl kickstart -k gui/$(id -u)/org.nix-community.home.nixcache
```

To check the result, run `curl -i http://127.0.0.1:18765/nix-cache-info`. Don't
rely on `nsc auth check-login`: it can pass while the agent still fails.
