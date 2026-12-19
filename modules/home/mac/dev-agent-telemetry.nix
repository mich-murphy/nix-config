{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  agentPkgs = inputs.llm-agents.packages.${pkgs.stdenv.hostPlatform.system};
  log = "${config.home.homeDirectory}/Library/Logs/dev-agent-collector.log";
in
{
  programs.claude-code.package = lib.mkForce (
    pkgs.dev-agent-telemetry.wrapClaude agentPkgs.claude-code
  );

  launchd.agents.dev-agent-collector = {
    enable = true;
    config = {
      ProgramArguments = [ (lib.getExe pkgs.dev-agent-telemetry) ];
      RunAtLoad = true;
      KeepAlive = true;
      ThrottleInterval = 30;
      StandardOutPath = log;
      StandardErrorPath = log;
    };
  };
}
