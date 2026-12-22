{
  home,
  inputs,
  lib,
  pkgs,
}:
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
''
