# Deploy and recover

This page explains what continuous integration (CI) checks, how CI deploys `dev-01`, and how to
recover if a deploy fails. You apply changes to the Mac yourself.

## Check a deploy

If the deploy fails, rerun the failed jobs in the latest run with
`gh run rerun RUN_ID --failed`. Replace `RUN_ID` with the GitHub Actions run ID.
If `main` has moved on, rerunning an older job doesn't deploy its commit.

To see which revision each host runs, use the following commands:

| Host | Command |
| --- | --- |
| Mac | `darwin-version --configuration-revision` |
| `dev-01` | `ssh dev-01 cat .local/state/nix-config/revision` |

## Roll back

The rollback procedure depends on the host:

- On the Mac, run `sudo darwin-rebuild switch --rollback`.
- On `dev-01`, deploy-rs rolls back if activation fails or if it doesn't
  receive confirmation within 30 seconds after activation. To undo a
  successful deploy, revert the commit on `main`. If CI is down,
  [deploy an earlier `main` commit](#deploy-when-ci-is-down). The CI `deploy`
  job requires a built profile from the cache; it doesn't build the profile.

## What CI checks

To run the hooks and native flake checks locally, run the following commands:

```sh
nix develop --command prek run --all-files
nix flake check --no-update-lock-file
```

The [GitHub Actions workflow](../.github/workflows/check.yml) runs these jobs:

- On pull requests, `check` runs the hooks and `tests/ci.test.js`.
  The Linux and Mac build jobs run `nix flake check` with the committed lock
  file. For pull requests from forks, these jobs use GitHub-hosted runners
  without Namespace's cache.
- On pushes to `main`, both build jobs build their native checks, sign the
  outputs, and push the closures to the cache. CI deploys `dev-01` after the
  Linux build and cache push. The deploy doesn't wait for the Mac build, so
  `dev-01` can run a commit whose Mac build fails.

The Mac job doesn't build the Linux checks. When you run the Linux checks,
don't use `--no-build`: Bombadil needs to build files during evaluation.

## Deploy security

The following controls apply to a CI deploy:

- CI doesn't build the profile on `dev-01` (`remoteBuild = false`). The `dev`
  account isn't a trusted Nix user, so Nix requires a trusted signature on
  each copied path that isn't content-addressed. Determinate's installer writes `/etc/nix/nix.conf`, which trusts
  `cache.nixos.org` and FlakeHub Cache (keys `cache.flakehub.com-3` through
  `cache.flakehub.com-10`). The private repository manages
  `/etc/nix/nix.custom.conf`, which adds Numtide's key and `nix-config-1`, the
  key that CI uses to sign builds from `main`.
- `dev-01` doesn't sign in to FlakeHub or download from FlakeHub Cache itself.
  It can still accept a FlakeHub-signed path that deploy-rs copies to it.
  Anyone signed in as `dev` can build and activate a profile locally.
- The `deploy` job runs `.github/deploy-dev-01.sh fetch` to check the
  profile and everything that it depends on. Nix must trust a signature on each
  path, except for content-addressed paths. It then runs the script's `activate`
  subcommand, which deploys only if the commit is still the tip of `main` when
  the script checks.
- The job uses no SSH private key. It uses GitHub's OpenID Connect (OIDC)
  token to join the tailnet as an ephemeral `tag:ci` node, and it pins the
  `dev-01` SSH host key. The policy in the `tailscale-acl` repository limits
  `tag:ci` to port 22 and the `dev` user. Tailscale SSH ignores
  `authorized_keys`.

To create the runner's workload identity, go to **Trust credentials** >
**OpenID Connect** in Tailscale and enter the following values:

| Field | Value |
| --- | --- |
| Issuer | GitHub |
| Subject | `repo:mich-murphy/nix-config:environment:dev-01` |
| Scope | `auth_keys`, write |
| Tag | `tag:ci` |

Store the client ID in the `TS_DEPLOY_CLIENT_ID` variable in the GitHub
Actions `dev-01` environment. Only `main` can use that environment.

## Deploy when CI is down

Evaluate the `dev-01` profile on Linux, not on the Mac: Bombadil needs to
build files during evaluation. If GitHub Actions is down, connect to
`dev-01` over SSH as `dev`, and check out a commit from `main`. Then run the
following commands in Bash. They stop at the first failure, so a failed build
doesn't activate the old profile:

```sh
profile=$(nix build --no-link --print-out-paths .#deploy.nodes.dev-01.profiles.home.path) &&
  nix-env -p ~/.local/state/nix/profiles/home --set "$profile" &&
  PROFILE=~/.local/state/nix/profiles/home ~/.local/state/nix/profiles/home/deploy-rs-activate
```

Unlike a CI deploy, a manual deploy has the following limitations:

- `dev-01` doesn't check CI's signatures on the profile because it builds the
  profile itself.
- `dev-01` can't reach CI's cache, so it builds paths that it doesn't already
  have and can't fetch from `cache.nixos.org` or `cache.numtide.com`.
- A failed activation doesn't roll back automatically. To go back one
  generation, run `nix-env -p ~/.local/state/nix/profiles/home --rollback`,
  and then rerun the activation command in the preceding code block.

## Hand off an existing dev-01 profile

If you have an existing `dev-01` installation, hand off the profile **before
its first deploy** with the [driver 1 wrapper](../modules/home/deploy.nix).
Skip this procedure on a new installation. deploy-rs selects `home`, and Home
Manager links its files without selecting a second profile. Don't run a
separate `home-manager switch` on this host.

To hand off the profile, follow these steps:

1. Pause deployments and stop applications that write settings. As `dev`, run
   the following commands to inspect the active selectors, generation links,
   and Home Manager's record of linked files:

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

2. If you find a dangling link, ambiguous selectors, different activation
   scripts, or anything that still depends on `home-manager`, stop. Check
   shell scripts, services, and recovery jobs. Record the exact link targets
   and retain the old generation. The wrapper rejects an existing
   `home-manager` selector, including a dangling link, in any of the three
   profile directories.
3. After the audit, rename **only** the `home-manager` selector to an unused
   name in the same directory. Keep `home`, numbered links, and garbage
   collection roots intact. If you cancel before deploying, rename the
   selector back only if the original name is still free. Don't overwrite
   another link.
4. After deployment, verify that `home/activate` and `current-home/activate`
   resolve to the same script, that the revision and skills match, and that
   no second selector exists. If you roll back to an old generation, its
   wrapper can recreate `home-manager` and merge Codex settings again.
   Repeat the audit before you retry.

The wrapper records the linked generation after `linkGeneration` so that
Home Manager can remove rejected links on rollback. The marker alone doesn't
prove that activation succeeded. Check the deploy result and files,
especially if linking or updating the marker failed.
