{
  description = "nix-darwin and Home Manager configuration for my machines";
  inputs = {
    nixpkgs.url = "github:nixos/nixpkgs/nixpkgs-unstable";
    darwin.url = "github:nix-darwin/nix-darwin/master";
    darwin.inputs.nixpkgs.follows = "nixpkgs";
    home-manager.url = "github:nix-community/home-manager";
    home-manager.inputs.nixpkgs.follows = "nixpkgs";
    deploy-rs.url = "github:serokell/deploy-rs";
    deploy-rs.inputs.nixpkgs.follows = "nixpkgs";
    deploy-rs.inputs.flake-compat.follows = "";
    determinate.url = "https://flakehub.com/f/DeterminateSystems/determinate/3";
    llm-agents.url = "github:numtide/llm-agents.nix";
    skills.url = "github:mich-murphy/skills";
    skills.inputs.nixpkgs.follows = "nixpkgs";
    tokyonight.url = "github:folke/tokyonight.nvim";
    tokyonight.flake = false;
  };

  outputs =
    inputs@{
      self,
      nixpkgs,
      darwin,
      home-manager,
      deploy-rs,
      ...
    }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "aarch64-darwin"
        "x86_64-linux"
      ];
      forAllSystems = lib.genAttrs systems;
      pkgsFor = forAllSystems (
        system:
        import nixpkgs {
          inherit system;
          config.allowUnfree = true;
          overlays = [ self.overlays.default ];
        }
      );

      revision = self.rev or self.dirtyRev or "unknown";

      mkDarwin =
        host:
        darwin.lib.darwinSystem {
          modules = [
            home-manager.darwinModules.home-manager
            inputs.determinate.darwinModules.default
            ./hosts/${host}
            (
              { config, ... }:
              {
                nixpkgs.pkgs = pkgsFor.${config.nixpkgs.hostPlatform.system};

                system.configurationRevision = revision;

                home-manager = {
                  extraSpecialArgs = { inherit inputs; };
                  users.${config.system.primaryUser}.imports = [
                    ./modules/home
                    ./hosts/${host}/home.nix
                  ];
                };
              }
            )
          ];
        };

      mkHome =
        host: system:
        home-manager.lib.homeManagerConfiguration {
          pkgs = pkgsFor.${system};
          extraSpecialArgs = { inherit inputs; };
          modules = [
            ./modules/home
            ./hosts/${host}/home.nix
            { xdg.stateFile."nix-config/revision".text = "${revision}\n"; }
          ];
        };

      deployPkgs = pkgsFor.x86_64-linux.appendOverlays [
        deploy-rs.overlays.default
        (_: prev: {
          deploy-rs = {
            inherit (pkgsFor.x86_64-linux) deploy-rs;
            inherit (prev.deploy-rs) lib;
          };
        })
      ];

      githubAccountCheck =
        pkgs: host: home:
        let
          key = name: "${home.home.homeDirectory}/.ssh/${name}.pub";
        in
        pkgs.runCommand "${host}-github-accounts" { nativeBuildInputs = [ pkgs.openssh ]; } ''
          export HOME=$TMPDIR
          expect() {
            want=$1
            shift
            got=$(ssh -F ${home.home-files}/.ssh/config -T -G "$@" \
              | grep -E '^(controlmaster|identitiesonly|identityfile) ' | sort | paste -sd ' ' -)
            if [ "$got" != "$want" ]; then
              echo "ssh -G $*: got '$got', want '$want'"
              exit 1
            fi
          }
          personal="controlmaster false identitiesonly yes identityfile ${key "github"} identityfile none"
          work="controlmaster false identitiesonly yes identityfile ${key "github_bc"} identityfile none"
          expect "$personal" github.com
          expect "$personal" ssh.github.com
          expect "$work" -P github-bc github.com
          expect "$work" -P github-bc ssh.github.com
          expect "controlmaster false identitiesonly yes identityfile none" example.org
          touch "$out"
        '';
      nixCacheConfigCheck =
        pkgs:
        let
          darwinCache = self.darwinConfigurations.mut1ny.config.determinateNix.customSettings;
          wantSubstituters = lib.concatStringsSep " " darwinCache.substituters;
          wantKeys = lib.concatStringsSep " " darwinCache.extra-trusted-public-keys;
        in
        pkgs.runCommand "nix-cache-config"
          {
            nativeBuildInputs = [
              pkgs.jq
              pkgs.yq-go
            ];
          }
          ''
            errors=$(
              yq -o=json . ${./.github/workflows/check.yml} | jq -r \
                --arg wantSub ${lib.escapeShellArg wantSubstituters} \
                --arg wantKeys ${lib.escapeShellArg wantKeys} '
                [
                  .jobs | to_entries[] | .key as $job
                  | .value.steps[] | select(.with["extra-conf"]?)
                  | (
                      .with["extra-conf"]
                      | split("\n")
                      | map(select(length > 0))
                      | map(capture("^(?<key>[^=]+?)\\s*=\\s*(?<value>.*)$"))
                      | from_entries
                    ) as $kv
                  | {
                      job: $job,
                      substituters: ($kv.substituters // ""),
                      keys: ($kv["extra-trusted-public-keys"] // "")
                    }
                ] as $entries
                | if ($entries | length) == 0 then
                    "no Determinate Nix extra-conf blocks found in .github/workflows/check.yml"
                  else
                    $entries[]
                    | (
                        if .substituters != $wantSub then
                          ".github/workflows/check.yml job \(.job) substituters drift from modules/darwin/nix.nix\n  workflow: \(.substituters)\n  darwin:   \($wantSub)"
                        else empty end
                      ),
                      (
                        if .keys != $wantKeys then
                          ".github/workflows/check.yml job \(.job) extra-trusted-public-keys drift from modules/darwin/nix.nix\n  workflow: \(.keys)\n  darwin:   \($wantKeys)"
                        else empty end
                      )
                  end
              '
            )
            if [ -n "$errors" ]; then
              printf '%s\n' "$errors"
              echo "Keep substituters and extra-trusted-public-keys identical in modules/darwin/nix.nix and .github/workflows/check.yml."
              exit 1
            fi
            touch "$out"
          '';
      noWorkingNotesCheck =
        pkgs:
        pkgs.runCommand "no-working-notes" { } ''
          pattern='(^|/)(faults|scratchbook|scratch|\.scratch|notes|agent-notes|findings|writeups|handoff)/|^(GARDEN_REPORT|NOTES|SCRATCH[^/]*|HANDOFF[^/]*|[^/]+-notes)\.md$'
          bad=$(
            cd ${self}
            find . -mindepth 1 ! -type d | sed 's|^\./||' | sort | grep -iE "$pattern" || true
          )
          if [ -n "$bad" ]; then
            printf '%s\n' "$bad"
            echo "Keep working notes out of the repo; put them in the PR description or an issue instead."
            exit 1
          fi
          touch "$out"
        '';
      piPackageFor = {
        aarch64-darwin =
          let
            darwin = self.darwinConfigurations.mut1ny.config;
          in
          darwin.home-manager.users.${darwin.system.primaryUser}.programs.pi-coding-agent.package;
        x86_64-linux = self.homeConfigurations."dev@dev-01".config.programs.pi-coding-agent.package;
      };
      piRouterTypesCheck =
        pkgs: pi:
        let
          tsconfig = pkgs.writeText "tsconfig.json" (
            builtins.toJSON {
              compilerOptions = {
                noEmit = true;
                strict = true;
                module = "nodenext";
                moduleResolution = "nodenext";
                target = "es2022";
                skipLibCheck = true;
                types = [ "node" ];
              };
              include = [ "pi-router/**/*.ts" ];
            }
          );
          packageJson = pkgs.writeText "package.json" (builtins.toJSON { type = "module"; });
        in
        pkgs.runCommand "pi-router-types"
          {
            nativeBuildInputs = [
              pkgs.nodejs
              pkgs.typescript
            ];
          }
          ''
            export HOME=$TMPDIR
            mkdir -p deps work
            cp ${pi.src}/package.json deps/package.json
            cp ${pi.npmDeps}/package-lock.json deps/package-lock.json
            (
              cd deps
              npm ci --offline --ignore-scripts --cache ${pi.npmDeps} --no-audit --no-fund --progress=false
            )
            cp -r ${./config/agents/pi-router} work/pi-router
            cp ${tsconfig} work/tsconfig.json
            cp ${packageJson} work/package.json
            mv deps/node_modules work/node_modules
            mkdir -p work/node_modules/@earendil-works
            ln -s ${pi.src} work/node_modules/@earendil-works/pi-coding-agent
            cd work
            if ! tsc -p .; then
              echo "config/agents/pi-router/index.ts does not type-check against pinned Pi ${pi.version}" >&2
              exit 1
            fi
            touch "$out"
          '';
      skillsPathsCheck =
        pkgs: home:
        let
          skillPkgs = inputs.skills.packages.${pkgs.stdenv.hostPlatform.system};
          skillsRev = inputs.skills.rev or inputs.skills.dirtyRev or "unknown";
          skillRoots = map (root: builtins.unsafeDiscardStringContext "${root}") [
            inputs.skills
            skillPkgs.default
            skillPkgs.agents
          ];
          fromSkills =
            path:
            let
              plain = builtins.unsafeDiscardStringContext path;
            in
            lib.any (root: plain == root || lib.hasPrefix "${root}/" plain) skillRoots;
          homeFileRefs = lib.concatLists (
            lib.mapAttrsToList (
              name: entry:
              lib.optional (entry.enable && entry.source != null) {
                ref = "home.file.${builtins.toJSON name}";
                path = "${entry.source}";
              }
            ) home.home.file
          );
          claudeCode = home.programs.claude-code or { };
          claudeEnabled = claudeCode.enable or false;
          claudeAgentRefs = lib.optionals claudeEnabled (
            lib.mapAttrsToList (name: value: {
              ref = "programs.claude-code.agents.${name}";
              path = "${value}";
            }) (claudeCode.agents or { })
          );
          claudeSkills = claudeCode.skills or { };
          claudeSkillRefs = lib.optionals claudeEnabled (
            if builtins.isAttrs claudeSkills && !lib.isDerivation claudeSkills then
              lib.mapAttrsToList (name: value: {
                ref = "programs.claude-code.skills.${name}";
                path = "${value}";
              }) claudeSkills
            else if claudeSkills != null then
              [
                {
                  ref = "programs.claude-code.skills";
                  path = "${claudeSkills}";
                }
              ]
            else
              [ ]
          );
          refs = lib.filter (entry: fromSkills entry.path) (
            homeFileRefs ++ claudeAgentRefs ++ claudeSkillRefs
          );
        in
        pkgs.runCommand "skills-paths" { } ''
          checked=0
          missing=0
          check_path() {
            ref=$1
            path=$2
            checked=$((checked + 1))
            if [ ! -e "$path" ]; then
              printf 'missing skills path: %s\n  referenced by: %s\n' "$path" "$ref"
              missing=$((missing + 1))
            fi
          }
          ${lib.concatMapStringsSep "\n" (
            entry: "check_path ${lib.escapeShellArg entry.ref} ${lib.escapeShellArg entry.path}"
          ) refs}
          if [ "$checked" -eq 0 ]; then
            echo "no skills input references found in home.file or programs.claude-code.{agents,skills}"
            exit 1
          fi
          if [ "$missing" -ne 0 ]; then
            printf 'pinned skills revision: %s\n' ${lib.escapeShellArg skillsRev}
            echo "Fix the path in modules/home/agents.nix or update the skills pin (nix flake update skills)."
            exit 1
          fi
          touch "$out"
        '';
      hostChecks = {
        aarch64-darwin =
          lib.concatMapAttrs (
            host: darwin:
            let
              home = darwin.config.home-manager.users.${darwin.config.system.primaryUser};
            in
            {
              "${host}-system" = darwin.config.system.build.toplevel;
              "${host}-github-accounts" = githubAccountCheck pkgsFor.aarch64-darwin host home;
            }
          ) self.darwinConfigurations
          // {
            skills-paths =
              let
                darwin = self.darwinConfigurations.mut1ny;
                home = darwin.config.home-manager.users.${darwin.config.system.primaryUser};
              in
              skillsPathsCheck pkgsFor.aarch64-darwin home;
          };

        x86_64-linux = {
          dev-01-deploy-profile = self.deploy.nodes.dev-01.profiles.home.path;
          skills-paths = skillsPathsCheck pkgsFor.x86_64-linux self.homeConfigurations."dev@dev-01".config;
        }
        // deployPkgs.deploy-rs.lib.deployChecks self.deploy;
      };
    in
    {
      overlays = import ./overlays { inherit lib; };

      packages = forAllSystems (
        system:
        {
          inherit (pkgsFor.${system})
            moshi-hook
            plannotator-tui
            herdr-plugin-annotate
            namespace-devbox
            nixcache
            ;
        }
        // lib.optionalAttrs pkgsFor.${system}.stdenv.hostPlatform.isDarwin {
          inherit (pkgsFor.${system}) jankyborders;
        }
      );

      formatter = forAllSystems (system: pkgsFor.${system}.nixfmt-tree);

      devShells = forAllSystems (
        system:
        let
          pkgs = pkgsFor.${system};
        in
        {
          default = pkgs.mkShellNoCC {
            packages = [
              pkgs.prek
              pkgs.nixf-diagnose
              pkgs.nixfmt
              pkgs.nvd
              pkgs.deploy-rs
            ];
          };
        }
      );

      darwinConfigurations = lib.genAttrs [ "mut1ny" ] mkDarwin;

      homeConfigurations."dev@dev-01" = mkHome "dev-01" "x86_64-linux";

      deploy.nodes.dev-01 = {
        hostname = "dev-01";
        sshUser = "dev";
        remoteBuild = false;
        profiles.home.path =
          import ./modules/home/deploy.nix deployPkgs.deploy-rs.lib.activate
            self.homeConfigurations."dev@dev-01";
      };

      checks = forAllSystems (
        system:
        {
          moshi-hook-version = pkgsFor.${system}.moshi-hook.tests.version;
          plannotator-tui-version = pkgsFor.${system}.plannotator-tui.tests.version;
          namespace-devbox-version = pkgsFor.${system}.namespace-devbox.tests.version;
          dev-agent-telemetry-redaction = pkgsFor.${system}.dev-agent-telemetry.tests.redaction;
          dev-agent-telemetry-wrapper = pkgsFor.${system}.dev-agent-telemetry.tests.wrapper;
          nix-cache-config = nixCacheConfigCheck pkgsFor.${system};
          pi-router-types = piRouterTypesCheck pkgsFor.${system} piPackageFor.${system};
          no-working-notes = noWorkingNotesCheck pkgsFor.${system};
        }
        // hostChecks.${system}
      );
    };
}
