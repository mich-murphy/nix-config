# To-do list

Open work only. Last reviewed on 2026-12-07.

## On dev-01

- [ ] Record dev-01's hand-made hardening in the machines repository, so a
      rebuilt dev-01 keeps it: `/etc/nftables/lockdown.conf`, `/etc/nftables.conf`,
      the `nftables.service.d/10-own-tables-only.conf` drop-in, the masked
      `ssh.socket` and `ssh.service`, `/etc/docker/daemon.json`,
      `/etc/apt/apt.conf.d/52dev-01-unattended-upgrades` and
      `/etc/sysctl.d/60-dev-01-hardening.conf`. Keep the host keys in
      `/etc/ssh`, because CI pins the ed25519 key.
- [ ] Delete the installers' `claude`, `codex`, `node` and `npm` from
      `~/.local/bin`, stop the machines repository from installing them, and
      check `which claude codex pi`.
- [ ] Remove the nix-config checkout on dev-01. Nothing reads it.
- [ ] Confirm that `herdr plugin list` shows Annotate at `local:/nix/store/…`,
      and that an Annotate action from a Mac attached with `herdr --remote`
      runs it.

## Mac

- [ ] Bring back commit signing through 1Password's `op-ssh-sign`, from
      `refs/backup/pre-signing-removal/feat/git-ssh-signing`. First add
      `~/.ssh/github.pub` and `~/.ssh/github_bc.pub` as signing keys at
      <https://github.com/settings/ssh/new>. Check each with
      `gh api /users/<name>/ssh_signing_keys`.
- [ ] Check Mason in Neovim with `:Mason` and `:checkhealth mason`.
- [ ] Check that Pi's Claude SDK provider and Moshi's hooks work with the
      Nix-built agent CLIs, that `pi update --extensions` installs with Nix's
      npm, and that Codex shows no update banner.
- [ ] Test whether skhd and yabai keep their macOS permissions across an
      upgrade.
- [ ] When a macOS update fixes the Ctrl+number desktop shortcuts, remove the
      Dock-restart signals in `modules/darwin/window-management.nix` and the
      Shift+Alt+D binding in `config/skhd/skhdrc`.
- [ ] Add the unifi-controller key and the docker-host `ansible` key to
      1Password, then give each host an entry in `modules/home/mac/ssh.nix`.
- [ ] With Tailscale up, test `ssh docker-host true` and `ssh truenas true`.
- [ ] Check in System Settings that Siri is off after a switch.

## Agents

- [ ] Decide whether Moshi's gateway (`127.0.0.1:24543`) and mata
      (`127.0.0.1:59733`) need a token. Containers reach both through
      `host.orb.internal`.
- [ ] Install herdr-splits.nvim from Nix, the same way `modules/home/herdr.nix`
      links Annotate.

## Updates

On or after 2027-01-17, [update dependencies](README.md#update-dependencies),
then move the date on a month. Check the pins outside `flake.lock` too:

- [ ] GitHub Actions: check each release SHA and version comment, and the
      [Tailscale Linux amd64 archive and checksum](https://pkgs.tailscale.com/stable/).
- [ ] Pi: check [pi-extensions](https://github.com/mich-murphy/pi-extensions/commits/main)
      and [pi-subagents](https://www.npmjs.com/package/@gotgenes/pi-subagents).
- [ ] [Moshi](README.md#moshi), [devbox](https://github.com/namespacelabs/devbox/releases)
      and [nixcache](https://public.namespaceblobs.com/nixcache/releases/latest/nixcache.json):
      verify each platform's digest.
- [ ] [plannotator-tui](https://github.com/plannotator/plannotator-tui/releases)
      and [Annotate](https://github.com/plannotator/herdr-annotate/commits/main):
      update together. Check the Rust runtime version and Cargo hashes.
- [ ] [JankyBorders](https://github.com/FelixKratz/JankyBorders/releases):
      [refresh the patches](README.md#update-patched-packages) if needed.
- [ ] [herdr-splits.nvim](https://github.com/lmilojevicc/herdr-splits.nvim/tags):
      update the install command and reinstall on both hosts.

## Decisions

- [ ] Decide whether dev-01 refuses activations that don't come from CI.
