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
  skills = config.nixConfig.skills;
  skillNames = [
    "bro"
    "coordinator"
    "correct"
    "evidence"
    "no-comments"
    "no-prose"
  ];
  propertyTestingSkills =
    let
      hegel = pkgs.fetchFromGitHub {
        owner = "hegeldev";
        repo = "hegel-skill";
        rev = "88dc42e0751539d8c68208a8210f70f34f3e275d";
        hash = "sha256-Pr8PvBQCpsAYjm2y0PVPVq1GsHhTdW8Bh9yt05Auqug=";
      };
      bombadil = pkgs.fetchFromGitHub {
        owner = "antithesishq";
        repo = "bombadil";
        rev = "dcf10359b387675b498cceb6b4eb2b98921ff120";
        hash = "sha256-IXS02sD3OyaL5Iw/ySG9nSYVEYsgKv0LVr1mP1nVmGM=";
      };
      antithesisSkills = pkgs.fetchFromGitHub {
        owner = "antithesishq";
        repo = "antithesis-skills";
        rev = "acd775db74f55d47c037a3ee97858bd0c96791aa";
        hash = "sha256-tAUMQDkq4eCCzEZaoLnM6sNlahgf2U0+pdppwKDWONg=";
      };
      antithesisPlugin = pkgs.fetchFromGitHub {
        owner = "antithesishq";
        repo = "antithesis-plugin";
        rev = "0ef593ddcfe13bd7ad3ebe09861461547e9d4aec";
        hash = "sha256-XSTCmHIqBTeKNR0b/tdyM20QYVJfMCYyQbqnesW6WRQ=";
      };
    in
    {
      hegel = "${hegel}/skills/hegel";
      hegel-review = "${hegel}/skills/hegel-review";
      fuzzing-with-bombadil = "${bombadil}/.agents/skills/fuzzing-with-bombadil";
      writing-bombadil-specifications = "${bombadil}/.agents/skills/writing-bombadil-specifications";
      investigating-bombadil-failures = "${bombadil}/.agents/skills/investigating-bombadil-failures";
      antithesis = "${antithesisPlugin}/plugins/antithesis/skills/antithesis";
      antithesis-research = "${antithesisSkills}/antithesis-research";
    };
  liveLink = path: config.lib.file.mkOutOfStoreSymlink path;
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
    ".agents/skills".source = liveLink skills;
    ".claude/CLAUDE.md".source = agentFile;
    ".codex/AGENTS.md".source = agentFile;
    ".config/amp/AGENTS.md".source = agentFile;
    ".gemini/AGENTS.md".source = agentFile;
    ".pi/agent/AGENTS.md".source = agentFile;
    "${config.programs.pi-coding-agent.configDir}/themes/${piThemeName}.json".source =
      (pkgs.formats.json { }).generate "${piThemeName}.json"
        piTheme;
  }
  // lib.listToAttrs (
    map (name: {
      name = ".claude/skills/${name}";
      value.source = liveLink "${skills}/${name}";
    }) skillNames
  );

  programs.claude-code = {
    enable = true;
    package = agentPkgs.claude-code;
    mutableSettings = true;
    skills = propertyTestingSkills;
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
    package = agentPkgs.codex;
    mutableSettings = true;
    settings.check_for_update_on_startup = false;
    skills = propertyTestingSkills;
  };

  programs.antigravity-cli = {
    enable = true;
    package = agentPkgs.antigravity-cli;
  };

  home.sessionVariables.AGY_CLI_DISABLE_AUTO_UPDATE = "true";

  home.packages = [
    agentPkgs.amp
    pkgs.bombadil
    pkgs.snouty
  ];

  programs.pi-coding-agent = {
    enable = true;
    package = agentPkgs.pi;
    extraPackages = [ pkgs.nodejs ];
    mutableSettings = true;
    settings = {
      compaction.modelOverrides =
        lib.genAttrs
          (map (id: "claude/${id}") [
            "claude-5.5-sonnet"
            "claude-5.5-opus"
            "claude-5.2-fable"
            "claude-5.5-haiku"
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
      skills = lib.attrValues propertyTestingSkills;
      theme = piThemeName;
      treeFilterMode = "no-tools";
    };
  };

}
