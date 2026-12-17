{ input, inputs }:
let
  d = builtins.fromJSON input;
  native = inputs.nixpkgs.legacyPackages.${builtins.currentSystem};
  lib = import (inputs.home-manager + "/modules/lib/stdlib-extended.nix") native.lib;
  package = name: {
    type = "derivation";
    outPath = d.root;
    meta.mainProgram = name;
  };
  pkgs = {
    stdenv.hostPlatform = {
      isDarwin = d.darwin;
      isLinux = !d.darwin;
    };
    herdr = package "herdr";
    moshi-hook = package "moshi-hook";
    inherit (native) jq writeShellApplication;
    herdr-plugin-annotate = "${d.root}/annotate";
  };
  config = {
    home.homeDirectory = d.home;
    programs.antigravity-cli.enable = d.antigravity;
    targets.darwin.copyApps.directory = "Applications/Home Manager Apps";
  };
  herdr = import ../modules/home/herdr.nix { inherit config lib pkgs; };
  moshi = import ../modules/home/moshi.nix { inherit config lib pkgs; };
  actions =
    (lib.evalModules {
      modules = [
        { options.activation = lib.mkOption { type = lib.hm.types.dagOf lib.types.lines; }; }
        { activation = herdr.home.activation // moshi.home.activation; }
      ];
    }).config.activation;
  render =
    names:
    (lib.hm.dag.topoSort (
      lib.genAttrs d.predecessors (name: lib.hm.dag.entryAnywhere "record step ${name}")
      // lib.getAttrs names actions
    )).result;
in
if d.coexistence or false then
  native.writeShellScript "replay-integrations" ''
    set -euo pipefail
    export PATH="${
      lib.makeBinPath [
        native.coreutils
        native.gnugrep
      ]
    }:$PATH"
    source ${inputs.home-manager}/lib/bash/home-manager.sh
    ${actions.herdrIntegrations.data}
    ${actions.moshiHooks.data}
  ''
else
  native.writeText "integration-actions.json" (
    builtins.toJSON {
      homeManager = inputs.home-manager.outPath;
      bash = native.runtimeShell;
      grep = lib.getExe native.gnugrep;
      cmp = lib.getExe' native.diffutils "cmp";
      coreutils = "${native.coreutils}/bin";
      herdr = render [
        "herdrIntegrations"
        "herdrAnnotatePlugin"
      ];
      moshi = render ([ "moshiHooks" ] ++ lib.optional (!d.darwin) "moshiHookCopy");
      edges = lib.mapAttrs (_: v: v.after) actions;
    }
  )
