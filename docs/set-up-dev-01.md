# Set up dev-01

This page explains how to prepare `dev-01` for its first deploy and configure
its remote Docker builder. The flake output `homeConfigurations."dev@dev-01"`
provides standalone Home Manager for this host.

## Prepare for the first deploy

A separate, private repository sets up everything outside `/home/dev`. On
`dev-01`, follow these steps:

1. Install Nix with flakes enabled.
2. Create the `dev` user with `/home/dev` as its home directory. Install
   Tailscale, and run `tailscale set --ssh`. `dev-01` accepts SSH connections
   only from the tailnet, and the tailnet policy determines who can sign in.
3. Sign in as `dev`, and stay signed in as `dev` for the next step. Clone the
   Neovim repository to `~/.config/nvim`.
4. Create `~/.gitconfig-work` for the work Git identity. The
   [host's Home Manager configuration](../hosts/dev-01/home.nix) includes
   that file and sets `TMPDIR`. Create the directory that `TMPDIR` names.
5. After the first deploy, [install the herdr-splits plugin](set-up-mac.md#install-the-herdr-splits-plugin).

## Build Docker images

The [Namespace module](../hosts/dev-01/namespace.nix) adds `ns-buildx`, which
runs `nsc docker buildx` with a token. The token grants builder access and
workspace lookup, not cache writes. `dev-01` doesn't have an `nsc login`
session and can't write to Namespace's caches with this setup.

If you're a workspace administrator, run the following commands in Bash on the
Mac to create the token and copy it to `dev-01`:

```sh
umask 077
tmp=$(mktemp -d)
nsc token create --name dev-01-docker-builder --expires_in 8760h \
  --grant '{"resource_type":"builder","resource_id":"*","actions":["ensure","access"]}' \
  --grant '{"resource_type":"tenant","resource_id":"*","actions":["get"]}' \
  --token_file "$tmp/builder.json"
ssh dev-01 'umask 077; mkdir -p ~/.config/namespace && chmod 700 ~/.config/namespace'
scp "$tmp/builder.json" dev-01:.config/namespace/builder.json
rm -rf "$tmp"
```

On `dev-01`, run `ns-buildx` to register the `nsc-remote` builder. Then build
with `docker buildx build --builder nsc-remote`.
