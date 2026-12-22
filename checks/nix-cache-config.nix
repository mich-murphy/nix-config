{
  lib,
  pkgs,
  self,
}:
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
      yq -o=json . ${../.github/workflows/check.yml} | jq -r \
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
  ''
