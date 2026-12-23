{
  config,
  lib,
  pkgs,
  ...
}:
let
  log = "${config.home.homeDirectory}/Library/Logs/herdr-load.log";
in
{
  launchd.agents.herdr-load = {
    enable = true;
    config = {
      ProgramArguments = [
        (lib.getExe pkgs.herdr-load)
        "${config.xdg.configHome}/herdr/herdr.sock"
        "${config.home.homeDirectory}/.orbstack/run/docker.sock"
      ];
      RunAtLoad = true;
      KeepAlive = true;
      StandardOutPath = log;
      StandardErrorPath = log;
    };
  };
}
