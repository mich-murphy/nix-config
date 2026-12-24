activate: home:
let
  deployed = home.extendModules {
    modules = [
      (
        { lib, ... }:
        let
          afterLinking = lib.filterAttrs (
            _: entry: builtins.elem "linkGeneration" entry.after
          ) home.config.home.activation;
        in
        {
          home.activation.recordLinkedGeneration =
            lib.hm.dag.entryBetween (builtins.attrNames afterLinking) [ "linkGeneration" ]
              ''
                run --silence nix-store --realise "$newGenPath" --add-root "$currentGenGcPath"
              '';
        }
      )
    ];
  };
in
activate.custom deployed.activationPackage ''
  state=''${XDG_STATE_HOME:-$HOME/.local/state}
  for profiles in "$state/nix/profiles" "$state/home-manager/profiles" \
    "''${NIX_STATE_DIR:-/nix/var/nix}/profiles/per-user/$USER"; do
    if [[ -e $profiles/home-manager || -L $profiles/home-manager ]]; then
      echo "Audit and retire $profiles/home-manager before switching to deploy-rs profile ownership (see docs/deploy.md)." >&2
      exit 1
    fi
  done
  exec "$PROFILE/activate" --driver-version 1
''
