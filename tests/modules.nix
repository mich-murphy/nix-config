{ input, nixpkgs }:
let
  lib = import (nixpkgs + "/lib");
  data = builtins.fromJSON input;
  home = import ../modules/home {
    inherit lib;
    inputs = { };
    config = {
      home.activation = data.activation or { };
      systemd.user = data.units or { };
    };
  };
  darwin = import ../modules/darwin {
    inherit lib;
    config.launchd = data.jobs;
  };
  live = import ../modules/home/live-files.nix {
    inherit lib;
    inputs.self = ../.;
    config = {
      nixConfig.checkout = data.checkout;
      lib.file.mkOutOfStoreSymlink = target: { inherit target; };
    };
  };
  agents = import ../modules/home/agents.nix {
    inherit lib;
    config.programs.pi-coding-agent.configDir = ".pi/agent";
    pkgs.stdenv.hostPlatform.system = data.system;
    inputs.skills = {
      lib.names = data.names;
      packages.${data.system}.default = data.bundle;
    };
  };
  mole = import ../modules/home/mac/mole.nix {
    inherit lib;
    config = {
      home.homeDirectory = data.home;
      launchd.agents = data.agents;
    };
    pkgs.runCommand =
      _: attrs: _:
      attrs.agentLogs;
  };
  verdicts = module: map (entry: entry.assertion) module.assertions;
in
{
  home = verdicts home;
  darwin = verdicts darwin;
  live =
    let
      source = live.config.lib.nixConfig.file data.path;
    in
    builtins.tryEval (if builtins.isPath source then toString source else source);
  skills = lib.filterAttrs (key: _: lib.hasPrefix ".claude/skills" key) agents.home.file;
  logs = mole.xdg.configFile."mole/whitelist".source;
}
.${data.surface}
