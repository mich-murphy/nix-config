let
  lidAppleLogoOff = 0;
in
{
  imports = [ ../../modules/darwin ];

  networking = {
    computerName = "mut1ny";
    hostName = "mut1ny";
  };

  nixpkgs.hostPlatform = "aarch64-darwin";

  system.primaryUser = "michael";

  system.defaults.CustomSystemPreferences."com.apple.CoreBrightness".LEBacklightMode =
    lidAppleLogoOff;

  system.stateVersion = 7;
}
