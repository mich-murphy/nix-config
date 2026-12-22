{ home, inputs }:
let
  inherit (inputs.nixpkgs) lib;
  system = builtins.currentSystem;
  pkgs = import inputs.nixpkgs {
    inherit system;
    overlays = [
      inputs.deploy-rs.overlays.default
      (_: prev: {
        deploy-rs = {
          inherit (inputs.nixpkgs.legacyPackages.${system}) deploy-rs;
          inherit (prev.deploy-rs) lib;
        };
      })
    ];
  };
  saveDuringCompare = pkgs.writeShellScriptBin "cmp" ''
    save() {
      if [[ ''${SAVE_AT:-} == "$1" && "$target" == "$HOME/$barrier" && -f "$HOME/app-save" ]]; then
        ${pkgs.coreutils}/bin/mv "$HOME/app-save" "$HOME/$SAVE_PATH" || exit 2
      fi
    }
    target="''${!#}"
    barrier=''${SAVE_PATH:-}
    if [[ $barrier == .codex/config.toml ]]; then
      barrier=.pi/agent/settings.json
    fi
    save before
    ${pkgs.diffutils}/bin/cmp "$@"
    status=$?
    save after
    exit "$status"
  '';
  generation =
    revision: names:
    let
      bundle = pkgs.linkFarm "skills-${revision}" (
        lib.genAttrs names (name: pkgs.writeTextDir "SKILL.md" "${revision}/${name}")
      );
      agents = import ../modules/home/agents.nix {
        inherit lib pkgs;
        config.programs.pi-coding-agent.configDir = ".pi/agent";
        inputs = { };
      };
      skills =
        import "${inputs.skills}/home-module.nix"
          {
            lib.names = names;
            packages.${system}.default = bundle;
          }
          {
            inherit lib pkgs;
            config.programs.pi-coding-agent.configDir = ".pi/agent";
          };
      config = inputs.home-manager.lib.homeManagerConfiguration {
        inherit pkgs;
        extraSpecialArgs.pkgs = pkgs // {
          diffutils = pkgs.symlinkJoin {
            name = "diffutils-with-app-save";
            paths = [
              saveDuringCompare
              pkgs.diffutils
            ];
          };
        };
        modules = [
          ({ lib, ... }: {
            imports = lib.optional (revision != "legacy") ../modules/home/forget-settings.nix;
            home.username = "hm-test";
            home.homeDirectory = home;
            home.stateVersion = "26.05";
            home.file = lib.filterAttrs (name: _: lib.hasPrefix ".claude/skills" name) skills.home.file // {
              ".codex/AGENTS.md".text = "test";
            };
            xdg.stateFile."nix-config/revision".text = "${revision}\n";
            programs.claude-code = {
              enable = true;
              package = null;
              inherit (agents.programs.claude-code) mutableSettings;
              settings = {
                inherit (agents.programs.claude-code.settings) editorMode;
                env.${revision} = "nix";
              };
            };
            programs.codex =
              agents.programs.codex
              // {
                package = null;
              }
              // lib.optionalAttrs (revision == "legacy") {
                mutableSettings = true;
                settings.check_for_update_on_startup = false;
              };
            programs.pi-coding-agent = {
              enable = true;
              package = null;
              inherit (agents.programs.pi-coding-agent) mutableSettings;
              settings = {
                inherit (agents.programs.pi-coding-agent.settings) quietStartup;
                theme = revision;
                compaction.modelOverrides.${revision}.reserveTokens = 1;
                packages = [ "npm:${revision}" ];
              };
            };
            targets.darwin.copyApps.enable = false;
            targets.darwin.linkApps.enable = false;
            systemd.user.enable = false;
            manual.manpages.enable = false;
            home.activation = {
              installPackages = lib.mkForce (lib.hm.dag.entryAnywhere ":");
              setupLaunchAgents = lib.mkForce (lib.hm.dag.entryAnywhere ":");
              interrupt = lib.hm.dag.entryBetween [ "piCodingAgentMutableSettings" ] [ "linkGeneration" ] ''
                if [[ ''${INTERRUPT:-} == ${revision} ]]; then
                  echo "interrupted ${revision} after linkGeneration" >&2
                  exit 42
                fi
              '';
            };
          })
        ];
      };
    in
    if revision == "legacy" then
      pkgs.deploy-rs.lib.activate.home-manager config
    else
      import ../modules/home/deploy.nix pkgs.deploy-rs.lib.activate config;
  initial = [
    "hegel"
    "evidence"
  ];
in
{
  legacy = generation "legacy" initial;
  previous = generation "previous" initial;
  next = generation "next" [
    "hegel"
    "hegel-review"
  ];
}
