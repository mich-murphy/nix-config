{ pkgs, ... }:
let
  moshServer = "${pkgs.mosh}/bin/mosh-server";
in
{
  environment.variables.HOMEBREW_NO_ENV_HINTS = "1";

  environment.systemPackages = [
    pkgs.tmux
    pkgs.mosh
    pkgs.nmap
    pkgs.gnused
    pkgs.mas
  ];

  system.activationScripts.postActivation.text = ''
    firewall=/usr/libexec/ApplicationFirewall/socketfilterfw
    "$firewall" --add ${moshServer}
    "$firewall" --unblockapp ${moshServer}
    "$firewall" --listapps \
      | /usr/bin/sed -nE 's|^[0-9]+ : (/nix/store/[^/]+-mosh-[^/]+/bin/mosh-server) *$|\1|p' \
      | while read -r allowed; do
          if [ "$allowed" != ${moshServer} ]; then
            "$firewall" --remove "$allowed"
          fi
        done

    xcode=/Applications/Xcode.app/Contents/Developer
    if [ -d "$xcode" ]; then
      if [ "$(xcode-select -p 2>/dev/null)" != "$xcode" ]; then
        xcode-select -s "$xcode"
      fi
      DEVELOPER_DIR="$xcode" xcodebuild -license check >/dev/null 2>&1 \
        || DEVELOPER_DIR="$xcode" xcodebuild -license accept \
        || echo "warning: could not accept the Xcode license" >&2
      DEVELOPER_DIR="$xcode" xcodebuild -checkFirstLaunchStatus \
        || DEVELOPER_DIR="$xcode" xcodebuild -runFirstLaunch \
        || echo "warning: Xcode first-launch tasks failed" >&2
    fi
  '';

  programs._1password.enable = true;

  fonts.packages = [
    pkgs.nerd-fonts.jetbrains-mono
    pkgs.nerd-fonts.monaspice
    pkgs.nerd-fonts.departure-mono
    pkgs.nerd-fonts._0xproto
  ];

  homebrew = {
    enable = true;
    enableFishIntegration = true;
    onActivation = {
      autoUpdate = true;
      upgrade = true;
      cleanup = "uninstall";
      extraEnv = {
        HOMEBREW_NO_ENV_HINTS = "1";
        HOMEBREW_SERVICES_NO_DOMAIN_WARNING = "1";
      };
    };
    brews = [ "xcodegen" ];
    casks = [
      "ghostty"
      "karabiner-elements"
      "whichspace"
      "1password"
      "stats"
      "obsidian"
      "zotero"
      "tailscale-app"
      "thaw"
      "firefox"
      "google-chrome"
      "iina"
      "plexamp"
      "spotify"
      "slack"
      "orbstack"
      "raycast"
      "linearmouse"
      "wispr-flow"
      "fluidvoice"
      "nextcloud"
    ];
    masApps = {
      "Xcode" = 497799835;
      "Windows App" = 1295203466;
      "Supernote Partner" = 1494992020;
    };
  };
}
