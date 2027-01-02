<h1>
<picture>
  <source media="(max-width: 1150px)" srcset="docs/images/header-narrow.svg">
  <img src="docs/images/header.svg" alt="Nix configuration">
</picture>
</h1>

This flake configures my Mac and a cloud development machine with nix-darwin and Home Manager. It's my own setup, so use it as a reference rather than a template.

## How it works

The following table lists the hosts and what applies a change to each one:

| Host | Machine | Applied by |
| --- | --- | --- |
| `mut1ny` | MacBook Pro | You, with `darwin-rebuild` |
| `dev-01` | Ubuntu VM on Azure, Home Manager only | CI, after each push to `main` |

The following diagram shows how a change reaches each machine:

<picture>
  <source media="(max-width: 1150px)" srcset="docs/images/delivery-narrow.svg">
  <img src="docs/images/delivery.svg" alt="Checks run on a pull request. After a merge, CI builds for both systems and deploys dev-01. You switch the Mac by hand, at any time.">
</picture>

**Figure 1.** CI deploys the cloud machine, and you switch the Mac.

The deploy waits only for the Linux build. If activation on `dev-01` fails, the deploy rolls back by itself.

On the Mac, some files don't need a switch. The following diagram shows the difference:

<picture>
  <source media="(max-width: 1150px)" srcset="docs/images/live-files-narrow.svg">
  <img src="docs/images/live-files.svg" alt="An app reads a linked file from your checkout. A change to a Nix module needs darwin-rebuild switch first.">
</picture>

**Figure 2.** An edit to a linked file needs no switch, but the app might need a reload.

## Get started

To set up a new Mac, follow [Set up a Mac](docs/set-up-mac.md). To set up the cloud machine, follow [Set up dev-01](docs/set-up-dev-01.md).

## Make a change

1. Run the checks:

   ```sh
   nix develop --command prek run --all-files
   nix flake check --no-update-lock-file
   ```

2. Commit the change. Otherwise, the recorded revision ends in `-dirty`.
3. Check for pending Claude Code or Pi settings changes. A switch can [overwrite a concurrent save](docs/live-configuration.md#protect-settings-during-activation).
4. Apply the change to the Mac:

   ```sh
   sudo darwin-rebuild switch --flake .
   ```

5. If you changed the Nix caches or trusted keys, [restart the Nix daemon](docs/set-up-mac.md#restart-the-nix-daemon).
6. Merge to `main`. CI deploys `dev-01`.

To undo a switch on the Mac, run `sudo darwin-rebuild switch --rollback`. To undo a deploy, revert the commit on `main`.

## Repository layout

The following table shows where to find the main files:

| Path | Contents |
| --- | --- |
| `flake.nix` | Inputs, hosts, and the deploy target |
| `hosts/` | Settings for one host |
| `modules/darwin/` | nix-darwin modules for the Mac |
| `modules/home/` | Home Manager modules for every host |
| `modules/home/mac/` | Home Manager modules for the Mac only |
| `config/` | Application files that modules link or read |
| `pkgs/`, `overlays/` | Packages that nixpkgs lacks, and local patches |
| `checks/` | Tests of the evaluated configuration |

Put a setting in the module for its concern. If it applies to one host only, put it in `hosts/`.

## Learn more

- [Deploy security and recovery](docs/deploy.md)
- [Live configuration](docs/live-configuration.md)
- [Update dependencies and patched packages](docs/update.md)
- [Services and logs](docs/services.md)
- [Windows, desktops, and hotkeys](docs/desktop.md)

## Get help

To ask a question or report a problem, [open an issue](https://github.com/mich-murphy/nix-config/issues).

## License

[MIT](LICENSE). The font in the diagrams uses the [SIL Open Font License](docs/images/LICENSE-Monaspace.txt).
