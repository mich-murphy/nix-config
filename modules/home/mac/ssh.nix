{
  config,
  lib,
  pkgs,
  ...
}:
let
  onePasswordPublicKeys = {
    docker-host = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIIH1TgAtlovn+B5ojfw7JRFDi8UxcTkHym30wEg6jekF docker-host";
    github = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIHvs4jPIjoGP3YZJfJrk5+RFD50SCEQKSXvo5q7SYxQS GitHub - mich-murphy";
    github_bc = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAILeCwvXQKiDs6E4/uJdk8rnT2fbSZTP5bpx/nqyCrIVV GitHub - BusinessCraft";
    truenas = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIETvpceFBvOQy8fC0gIbsPDrZirDHK+KdNjX4mplCw5/ truenas";
  };
  namespaceDevboxSshHostFiles = "~/.namespace/ssh/*.ssh";
  onePasswordItemName = key: lib.concatStringsSep " " (lib.drop 2 (lib.splitString " " key));
  homePrefix = "${config.home.homeDirectory}/";
  toHomeRelative =
    path:
    if lib.hasPrefix "~/" path then
      lib.removePrefix "~/" path
    else if lib.hasPrefix homePrefix path then
      lib.removePrefix homePrefix path
    else
      null;
  identityFilesFor =
    entry:
    let
      raw = entry.data.IdentityFile or [ ];
      list = if builtins.isList raw then raw else [ raw ];
    in
    lib.filter (path: path != "none") list;
  configuredIdentityFiles = lib.concatLists (
    lib.mapAttrsToList (
      host: entry:
      map (path: {
        inherit host path;
        relative = toHomeRelative path;
      }) (identityFilesFor entry)
    ) config.programs.ssh.settings
  );
  referencedRelativePaths = lib.filter (p: p != null) (
    map (item: item.relative) configuredIdentityFiles
  );
in
{
  assertions =
    map (item: {
      assertion = item.relative != null && (config.home.file ? ${item.relative});
      message = "ssh.nix: programs.ssh.settings.${item.host} sets IdentityFile to ${item.path}, which Home Manager does not manage in home.file; add its public key to onePasswordPublicKeys in modules/home/mac/ssh.nix or fix the path";
    }) configuredIdentityFiles
    ++ lib.mapAttrsToList (name: key: {
      assertion = onePasswordItemName key != "";
      message = "ssh.nix: onePasswordPublicKeys.${name} has no 1Password item comment after the key material, so 1Password/ssh/agent.toml would emit an empty item name";
    }) onePasswordPublicKeys
    ++ lib.mapAttrsToList (name: _: {
      assertion = builtins.elem ".ssh/${name}.pub" referencedRelativePaths;
      message = "ssh.nix: onePasswordPublicKeys.${name} is not referenced by any programs.ssh.settings entry; remove the unused key or add a host entry for it";
    }) onePasswordPublicKeys;

  home.file = lib.mapAttrs' (
    name: key: lib.nameValuePair ".ssh/${name}.pub" { text = "${key}\n"; }
  ) onePasswordPublicKeys;

  xdg.configFile."1Password/ssh/agent.toml".source = (pkgs.formats.toml { }).generate "agent.toml" {
    ssh-keys = map (key: { item = onePasswordItemName key; }) (lib.attrValues onePasswordPublicKeys);
  };

  programs.ssh = {
    enable = true;
    enableDefaultConfig = false;
    includes = [ namespaceDevboxSshHostFiles ];
    settings = {
      "dev-01" = {
        HostName = "100.68.2.17";
        User = "dev";
        ControlMaster = "auto";
        ControlPath = "~/.ssh/cm-%C";
        ControlPersist = "5m";
      };

      "docker-host" = {
        User = "mm";
        IdentityFile = "~/.ssh/docker-host.pub";
      };

      "truenas" = {
        HostName = "10.77.20.101";
        User = "truenas_admin";
        ProxyJump = "docker-host";
        IdentityFile = "~/.ssh/truenas.pub";
      };

      "*" = {
        IdentityAgent = ''"~/Library/Group Containers/2BUA8C4S2C.com.1password/t/agent.sock"'';
        IdentitiesOnly = true;
        IdentityFile = "none";
        ForwardAgent = false;
        HashKnownHosts = true;
        ServerAliveInterval = 15;
        ServerAliveCountMax = 4;
      };
    };
  };
}
