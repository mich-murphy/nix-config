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

      hostChecks = {
        aarch64-darwin =
          lib.concatMapAttrs (
            host: darwin:
            let
              home = darwin.config.home-manager.users.${darwin.config.system.primaryUser};
            in
            {
              "${host}-system" = darwin.config.system.build.toplevel;
              "${host}-github-accounts" = import ./checks/github-accounts.nix {
                inherit host home;
                pkgs = pkgsFor.aarch64-darwin;
              };
            }
          ) self.darwinConfigurations
          // {
            skhd-zig-version = pkgsFor.aarch64-darwin.skhd-zig.tests.version;
            skills-paths =
              let
                darwin = self.darwinConfigurations.mut1ny;
                home = darwin.config.home-manager.users.${darwin.config.system.primaryUser};
              in
              import ./checks/skills-paths.nix {
                inherit home inputs lib;
                pkgs = pkgsFor.aarch64-darwin;
              };
          };

        x86_64-linux = {
          dev-01-deploy-profile = self.deploy.nodes.dev-01.profiles.home.path;
          skills-paths = import ./checks/skills-paths.nix {
            inherit inputs lib;
            home = self.homeConfigurations."dev@dev-01".config;
            pkgs = pkgsFor.x86_64-linux;
          };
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
            atlas-official
            moshi-hook
            plannotator-tui
            herdr-plugin-annotate
            namespace-devbox
            nixcache
            ;
        }
        // lib.optionalAttrs pkgsFor.${system}.stdenv.hostPlatform.isDarwin {
          inherit (pkgsFor.${system}) jankyborders skhd-zig;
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
          atlas-official-version = pkgsFor.${system}.atlas-official.tests.version;
          moshi-hook-version = pkgsFor.${system}.moshi-hook.tests.version;
          plannotator-tui-version = pkgsFor.${system}.plannotator-tui.tests.version;
          namespace-devbox-version = pkgsFor.${system}.namespace-devbox.tests.version;
          nix-cache-config = import ./checks/nix-cache-config.nix {
            inherit lib self;
            pkgs = pkgsFor.${system};
          };
        }
        // hostChecks.${system}
      );
    };
}
