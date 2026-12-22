{
  config,
  lib,
  pkgs,
  ...
}:
let
  programs = { inherit (config.programs) claude-code pi-coding-agent; };
  declared = lib.mapAttrs (
    name: program: (pkgs.formats.json { }).generate "${name}.json" program.settings
  ) programs;
  forget = name: program: ''
    previous=''${oldGenPath:-}/declared-settings/${name}.json
    if [[ -f $previous ]] && ! cmp -s "$previous" ${declared.${name}}; then
      (
        previouslyDeclared=$(<"$previous")
        export previouslyDeclared
        ${lib.hm.generators.mkImpureConfigMerger {
          inherit pkgs;
          format = "json";
          empty = "{}";
          mode = "600";
          path = "${program.configDir}/settings.json";
          staticSettings = declared.${name};
          jqOperation = builtins.readFile ./forget-settings.jq;
        }}
      )
    fi
  '';
in
{
  home.extraBuilderCommands = ''
    mkdir $out/declared-settings
    ${lib.concatMapAttrsStringSep "\n" (
      name: file: "ln -s ${file} $out/declared-settings/${name}.json"
    ) declared}
  '';

  home.activation.forgetRemovedSettings =
    lib.hm.dag.entryBetween
      [
        "claudeCodeSettings"
        "piCodingAgentMutableSettings"
      ]
      [ "linkGeneration" ]
      (lib.concatMapAttrsStringSep "\n" forget programs);
}
