{ config, lib, ... }:
let
  mutableNixProfilePrefix = "/nix/var/nix/profiles/";
  programOf =
    job:
    let
      sc = job.serviceConfig or { };
      args = sc.ProgramArguments or null;
    in
    if (sc.Program or null) != null then
      toString sc.Program
    else if builtins.isList args && args != [ ] then
      toString (builtins.head args)
    else
      null;
  checkJobs =
    kind: jobs:
    lib.mapAttrsToList (
      name: job:
      let
        program = programOf job;
      in
      {
        assertion = program == null || !(lib.hasPrefix mutableNixProfilePrefix program);
        message = "launchd.${kind}.${name} launches ${toString program} directly; launchd pins a job's executable code hash, so Nix upgrades break it with OS_REASON_CODESIGNING. Use launchd.${kind}.${name}.command (or script) so launchd starts /bin/sh instead";
      }
    ) jobs;
in
{
  imports = [
    ./system.nix
    ./nix.nix
    ./user.nix
    ./applications.nix
    ./window-management.nix
  ];

  assertions =
    checkJobs "daemons" config.launchd.daemons
    ++ checkJobs "agents" config.launchd.agents
    ++ checkJobs "user.agents" config.launchd.user.agents;
}
