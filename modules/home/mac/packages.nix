{ pkgs, ... }:
{
  home.packages = [
    pkgs.atlas-official
    pkgs.azure-cli
    pkgs.doctl
    pkgs.namespace-cli
    pkgs.namespace-devbox
  ];

  programs.neovim.extraPackages = [
    pkgs.ghostscript
    pkgs.imagemagick
    pkgs.mermaid-cli
    pkgs.nodejs
    pkgs.tectonic
  ];
}
