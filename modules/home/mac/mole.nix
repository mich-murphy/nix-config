{
  config,
  lib,
  pkgs,
  ...
}:
let
  logsDir = "${config.home.homeDirectory}/Library/Logs/";

  logsHeldOpenByAgents = lib.pipe config.launchd.agents [
    (lib.filterAttrs (_: agent: agent.enable))
    (lib.mapAttrsToList (
      _: agent: [
        agent.config.StandardOutPath
        agent.config.StandardErrorPath
      ]
    ))
    lib.flatten
    (lib.filter (path: path != null && lib.hasPrefix logsDir path))
    lib.unique
  ];

  moleBaseScript = "${pkgs.mole-cleaner}/libexec/mole/lib/core/base.sh";

  whitelistKeepingMoleDefaults =
    pkgs.runCommand "mole-whitelist"
      {
        agentLogs = lib.concatLines logsHeldOpenByAgents;
        passAsFile = [ "agentLogs" ];
      }
      ''
        awk '/^declare -a DEFAULT_WHITELIST_PATTERNS=\(/ { inside = 1; next } inside && /^\)/ { exit } inside' ${moleBaseScript} \
          | sed -E -n 's/^[[:space:]]*"(.*)"[[:space:]]*$/\1/p' \
          | sed -e 's|^\$HOME/|${config.home.homeDirectory}/|' -e 's|^\$FINDER_METADATA_SENTINEL$|FINDER_METADATA|' \
          > defaults
        if [ ! -s defaults ] || grep -v -E '^(/|FINDER_METADATA$)' defaults; then
          echo "DEFAULT_WHITELIST_PATTERNS in ${moleBaseScript} changed format" >&2
          exit 1
        fi
        cat defaults "$agentLogsPath" > $out
      '';
in
{
  home.packages = [ pkgs.mole-cleaner ];

  xdg.configFile."mole/whitelist".source = whitelistKeepingMoleDefaults;
}
