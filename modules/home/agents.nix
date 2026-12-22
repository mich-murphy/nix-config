{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  agentPkgs = inputs.llm-agents.packages.${pkgs.stdenv.hostPlatform.system};
  agentFile = config.lib.nixConfig.file "config/agents/AGENTS.md";
  skillPkgs = inputs.skills.packages.${pkgs.stdenv.hostPlatform.system};
  piDir = config.programs.pi-coding-agent.configDir;
  piAgents = ../../config/agents/pi-agents;
  piThemeName = "tokyonight-night";
  upstreamPiTheme = lib.importJSON "${config.lib.tokyonight.extras}/pi/tokyonight_night.json";
  piTheme = lib.recursiveUpdate upstreamPiTheme {
    name = piThemeName;
    colors = with upstreamPiTheme.colors; {
      mdCodeBlock = "";
      toolDiffAdded = success;
      toolDiffRemoved = error;
      toolDiffContext = muted;
      borderMuted = thinkingOff;
      thinkingLow = border;
      userMessageBg = selectedBg;
    };
  };
in
{
  home.file = {
    ".agents/skills".source = skillPkgs.default;
    ".claude/CLAUDE.md".source = agentFile;
    ".codex/AGENTS.md".source = agentFile;
    ".config/amp/AGENTS.md".source = agentFile;
    ".gemini/AGENTS.md".source = agentFile;
    ".pi/agent/AGENTS.md".source = agentFile;
    "${piDir}/agents/comment-sicko.md".source = "${skillPkgs.agents}/comment-sicko.md";
    "${piDir}/prompts/property-test-audit.md".source =
      "${inputs.skills}/prompts/property-test-audit.md";
    "${piDir}/themes/${piThemeName}.json".source =
      (pkgs.formats.json { }).generate "${piThemeName}.json"
        piTheme;
  }
  // lib.genAttrs' (builtins.attrNames (builtins.readDir piAgents)) (
    file: lib.nameValuePair "${piDir}/agents/${file}" { source = "${piAgents}/${file}"; }
  )
  // lib.genAttrs' inputs.skills.lib.names (
    name: lib.nameValuePair ".claude/skills/${name}" { source = "${skillPkgs.default}/${name}"; }
  );

  programs.claude-code = {
    enable = true;
    package = agentPkgs.claude-code;
    mutableSettings = true;
    agents.comment-sicko = "${skillPkgs.agents}/comment-sicko.md";
    settings = {
      autoCompactEnabled = true;
      autoContinueAtUsageLimit = false;
      autoMemoryEnabled = false;
      autoScrollEnabled = true;
      awaySummaryEnabled = false;
      cleanupPeriodDays = 3650;
      editorMode = "vim";
      enabledPlugins = {
        "frontend-design@claude-plugins-official" = false;
        "honeycomb@anthropic-plugin-directory" = true;
        "skill-creator@claude-plugins-official" = false;
      };
      env = {
        CLAUDE_CODE_PROMPT_CACHE_TTL = "1h";
        CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL = "1h";
        DISABLE_ERROR_REPORTING = "1";
        DISABLE_TELEMETRY = "1";
      };
      feedbackDrafts = "off";
      permissions = {
        defaultMode = "auto";
        allow = [
          "Read"
          "Glob"
          "Grep"
          "Edit"
          "Write"
          "Bash(nix fmt)"
          "Bash(nix flake*)"
          "Bash(nix eval*)"
          "Bash(nix search*)"
          "Bash(nix repl*)"
          "Bash(darwin-rebuild build --flake .)"
          "Bash(darwin-rebuild check --flake .)"
          "Bash(git status)"
          "Bash(git diff*)"
          "Bash(git log*)"
          "Bash(ls*)"
          "Bash(find*)"
          "Bash(mkdir*)"
          "Bash(brew info*)"
          "Bash(brew list*)"
          "Bash(brew search*)"
        ];
        deny = [
          "Bash(rm -rf*)"
          "Bash(rm -fr*)"
          "Bash(rm -Rf*)"
          "Bash(rm -fR*)"
          "Bash(rm -r -f*)"
          "Bash(rm -f -r*)"
          "Bash(find * -delete*)"
          "Bash(find * -exec rm*)"
          "Bash(find * -execdir rm*)"
          "Bash(darwin-rebuild switch*)"
          "Bash(nix-collect-garbage*)"
          "Bash(nix store gc*)"
          "Bash(nix store delete*)"
          "Bash(nix-store --gc*)"
          "Bash(nix-store --delete*)"
          "Bash(git push*--force*)"
          "Bash(git push -f*)"
          "Bash(git push * -f*)"
          "Bash(git push * +*)"
          "Bash(git reset*)"
          "Bash(git clean*)"
          "Bash(git checkout -- *)"
          "Bash(git checkout .)"
          "Bash(gh auth token*)"
          "Bash(brew uninstall*)"
          "Bash(brew install*)"
          "Bash(sudo*)"
          "Read(~/.ssh/**)"
          "Read(**/.env)"
          "Read(**/.env.*)"
        ];
      };
      promptSuggestionEnabled = false;
      skipAutoPermissionPrompt = true;
      skipDangerousModePermissionPrompt = true;
      skipWorkflowUsageWarning = true;
      spinnerVerbs = {
        mode = "replace";
        verbs = [
          "Fucking Shit Up"
          "One Big Cluster Fuck Coming Right Up"
          "Creating Some Quality AI Slop"
          "Taking A Big Shit On Your Codebase"
          "Priming The Slop Cannon"
        ];
      };
      theme = "dark-ansi";
      tui = "fullscreen";
      useAutoModeDuringPlan = true;
      voice = {
        enabled = true;
        mode = "hold";
      };
      worktree.baseRef = "fresh";
    };
  };

  programs.codex = {
    enable = true;
    package = pkgs.symlinkJoin {
      inherit (agentPkgs.codex) pname version meta;
      paths = [ agentPkgs.codex ];
      nativeBuildInputs = [ pkgs.makeBinaryWrapper ];
      postBuild = ''
        wrapProgram "$out/bin/codex" --add-flags "-c check_for_update_on_startup=false"
      '';
    };
  };

  programs.antigravity-cli = {
    enable = true;
    package = agentPkgs.antigravity-cli;
  };

  home.sessionVariables.AGY_CLI_DISABLE_AUTO_UPDATE = "true";

  home.packages = [
    agentPkgs.amp
    skillPkgs.bombadil
    pkgs.snouty
  ];

  programs.pi-coding-agent = {
    enable = true;
    package = pkgs.symlinkJoin {
      inherit (agentPkgs.pi) pname version meta;
      paths = [ agentPkgs.pi ];
      nativeBuildInputs = [ pkgs.makeBinaryWrapper ];
      postBuild = ''
        wrapProgram "$out/bin/pi" --set-default PI_CACHE_RETENTION long
      '';
    };
    extraPackages = [ pkgs.nodejs ];
    mutableSettings = true;
    settings = {
      compaction.modelOverrides =
        lib.genAttrs
          (map (id: "claude/${id}") [
            "claude-sonnet-5-6"
            "claude-opus-5-6"
            "claude-fable-5-2"
            "claude-haiku-5-5"
          ])
          (_: {
            reserveTokens = 616000;
          });
      collapseChangelog = true;
      enableInstallTelemetry = false;
      extensions = [ ];
      markdown.mermaid = "final";
      packages = [
        "git:github.com/mich-murphy/pi-extensions@main"
        "npm:@gotgenes/pi-subagents"
      ];
      quietStartup = true;
      retry.maxRetries = 6;
      showCacheMissNotices = true;
      theme = piThemeName;
      treeFilterMode = "no-tools";
    };
  };

}
