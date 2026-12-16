{
  config,
  lib,
  pkgs,
  ...
}:
let
  inherit (pkgs.stdenv.hostPlatform) isDarwin isLinux;
  moshiHookPredecessors = [
    "linkGeneration"
    "claudeCodeSettings"
    "piCodingAgentMutableSettings"
  ]
  ++ lib.optionals isDarwin [ "setupLaunchAgents" ]
  ++ lib.optionals isLinux [
    "moshiHookCopy"
    "reloadSystemd"
  ];
  exe = lib.getExe pkgs.moshi-hook;
  hookPath =
    if isDarwin then
      "${config.home.homeDirectory}/${config.targets.darwin.copyApps.directory}/MoshiHook.app/Contents/MacOS/moshi-hook"
    else
      "${config.home.homeDirectory}/.local/libexec/moshi-hook";
  targets = [
    "claude"
    "codex"
    "pi"
  ];
  serveArgs = [
    "serve"
    "--gateway-listen"
    "127.0.0.1:24543"
  ];
  servicePath = lib.concatStringsSep ":" (
    [ "${config.home.profileDirectory}/bin" ]
    ++ lib.optionals isDarwin [
      "/run/current-system/sw/bin"
      "/opt/homebrew/bin"
    ]
    ++ [
      "/nix/var/nix/profiles/default/bin"
      "/usr/local/bin"
      "/usr/bin"
      "/bin"
      "/usr/sbin"
      "/sbin"
      "${config.home.homeDirectory}/.local/bin"
    ]
  );
  wrapper =
    name:
    pkgs.writeShellApplication {
      inherit name;
      text = ''exec ${lib.escapeShellArg hookPath} "$@"'';
    };
  ensureHooks = pkgs.writeShellApplication {
    name = "moshi-ensure-hooks";
    runtimeInputs = [ pkgs.jq ];
    text = ''
      moshi=${lib.escapeShellArg hookPath}
      if [[ ! -x $moshi ]]; then
        echo "Moshi hooks not checked: $moshi is missing" >&2
        exit 0
      fi
      if status=$("$moshi" status --json) &&
        jq -e --argjson targets ${lib.escapeShellArg (builtins.toJSON targets)} '
          .hooks as $hooks |
          all($targets[]; . as $target | [$hooks[] | select(.target == $target) | .status] == ["current"])
        ' <<<"$status" >/dev/null; then
        exit 0
      fi
      socket=$(jq -r '.socketPath // empty' <<<"$status" || true)
      for _ in {1..20}; do
        [[ -S $socket ]] && break
        sleep 0.5
      done
      MOSHI_HOOK_SKIP_FIRST_RUN=1 "$moshi" install --target ${lib.concatStringsSep "," targets} \
        || echo "moshi-hook install failed; rerun it by hand" >&2
    '';
  };
in
{
  assertions = lib.optional isDarwin {
    assertion = config.targets.darwin.copyApps.enable;
    message = "moshi.nix: the service and the hooks run MoshiHook.app from the directory Home Manager's copyApps fills, so targets.darwin.copyApps.enable must stay on";
  };

  home.packages =
    map wrapper [
      "moshi-hook"
      "moshi"
    ]
    ++ lib.optional isDarwin pkgs.moshi-hook.app;

  launchd.agents.moshi-hook = lib.mkIf isDarwin {
    enable = true;
    config = {
      ProgramArguments = [ hookPath ] ++ serveArgs;
      EnvironmentVariables = {
        PATH = servicePath;
        NIX_RESTART_ON_VERSION = pkgs.moshi-hook.version;
      };
      KeepAlive = true;
      RunAtLoad = true;
      StandardOutPath = "${config.home.homeDirectory}/Library/Logs/moshi-hook.log";
      StandardErrorPath = "${config.home.homeDirectory}/Library/Logs/moshi-hook.log";
    };
  };

  systemd.user.services.moshi-hook = lib.mkIf isLinux {
    Unit = {
      Description = "Moshi agent-hooks daemon";
    };
    Service = {
      ExecStart = lib.escapeShellArgs ([ exe ] ++ serveArgs);
      Environment = "PATH=${servicePath}";
      Restart = "on-failure";
      RestartSec = 5;
    };
    Install.WantedBy = [ "default.target" ];
  };

  home.activation = {
    moshiHookCopy = lib.mkIf isLinux (
      lib.hm.dag.entryAfter [ "writeBoundary" ] ''
        (
          hook=${lib.escapeShellArg hookPath}
          if [[ ! -f $hook || -L $hook || $(stat -c %a "$hook") != 755 ]] || ! cmp -s ${exe} "$hook"; then
            run install -DT -m 755 ${exe} "$hook"
          fi
        )
      ''
    );

    moshiHooks = lib.hm.dag.entryAfter moshiHookPredecessors "run ${lib.getExe ensureHooks}";
  };
}
