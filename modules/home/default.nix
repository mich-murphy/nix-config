{
  config,
  inputs,
  lib,
  ...
}:
let
  systemOnlyTargets = [
    "local-fs.target"
    "multi-user.target"
    "network-online.target"
    "network-pre.target"
    "network.target"
    "nss-lookup.target"
    "remote-fs.target"
    "sysinit.target"
    "time-sync.target"
  ];
  unitRelationKeys = [
    "After"
    "Before"
    "BindsTo"
    "BindTo"
    "Conflicts"
    "JoinsNamespaceOf"
    "OnFailure"
    "OnSuccess"
    "PartOf"
    "PropagateReloadFrom"
    "PropagateReloadTo"
    "PropagatesReloadTo"
    "PropagatesStopTo"
    "ReloadPropagatedFrom"
    "Requires"
    "RequiresOverridable"
    "Requisite"
    "RequisiteOverridable"
    "StopPropagatedFrom"
    "Upholds"
    "Wants"
  ];
  relationTargets =
    value:
    lib.concatMap (entry: lib.filter builtins.isString (builtins.split "[ \t\n\r]+" (toString entry))) (
      lib.toList value
    );
  systemdUserAssertions =
    lib.concatMap
      (
        unitType:
        lib.mapAttrsToList (
          name: unitDef:
          let
            unit = unitDef.Unit or { };
            referenced = lib.concatMap (key: relationTargets (unit.${key} or [ ])) unitRelationKeys;
            invalid = lib.unique (lib.filter (target: builtins.elem target systemOnlyTargets) referenced);
          in
          {
            assertion = invalid == [ ];
            message = "systemd.user.${unitType}.${name} references system-only target(s) ${lib.concatStringsSep ", " invalid}, which user systemd instances do not provide and silently ignore; remove them or order against a user target such as default.target or basic.target";
          }
        ) (config.systemd.user.${unitType} or { })
      )
      [
        "services"
        "timers"
        "sockets"
        "paths"
        "slices"
        "targets"
        "mounts"
        "automounts"
      ];
in
{
  imports = [
    ./live-files.nix
    ./theme.nix
    ./shell.nix
    ./cli.nix
    ./git.nix
    ./neovim.nix
    ./yazi.nix
    ./herdr.nix
    ./moshi.nix
    ./agents.nix
    ./forget-settings.nix
  ];

  home = {
    enableNixpkgsReleaseCheck = false;

    shellAliases = {
      ls = "eza -la";
      cat = "bat";
    };

    sessionVariables = {
      LESS = "--chop-long-lines --HILITE-UNREAD --ignore-case --incsearch --jump-target=4 --LONG-PROMPT --no-init --quit-if-one-screen --RAW-CONTROL-CHARS --use-color --window=4";
    };

    file.".hushlogin".text = "";
  };

  nix.registry.nixpkgs.flake = inputs.nixpkgs;

  assertions =
    lib.mapAttrsToList (
      name: entry:
      let
        missing = lib.filter (other: !(config.home.activation ? ${other})) (entry.after ++ entry.before);
      in
      {
        assertion = missing == [ ];
        message = "home.activation.${name} is ordered against ${lib.concatStringsSep ", " missing}, which does not exist and which Home Manager silently ignores";
      }
    ) config.home.activation
    ++ systemdUserAssertions;

  manual.manpages.enable = false;
}
