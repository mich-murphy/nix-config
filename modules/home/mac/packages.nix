{ pkgs, ... }:
{
  home.packages = [
    pkgs.azure-cli
    pkgs.bun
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
