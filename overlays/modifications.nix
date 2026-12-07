{ llm-agents }:
final: prev: {
  pi =
    let
      upstream = llm-agents.packages.${final.stdenv.hostPlatform.system}.pi;
    in
    assert final.lib.assertMsg (upstream.version == "1.8.0") ''
      overlays/modifications.nix: llm-agents.nix now has Pi ${upstream.version},
      and the patches were written for 1.8.0. Drop each patch the new release
      fixes (expired OAuth in `auth check --no-refresh`, codemode discovery
      shapes), refresh the rest and update the version here (README.md,
      Update patched packages).
    '';
    upstream.overrideAttrs (old: {
      patches = (old.patches or [ ]) ++ [
        ./patches/pi/oauth-expiry.patch
        ./patches/pi/codemode-discovery.patch
      ];
    });

  jankyborders =
    assert final.lib.assertMsg (prev.jankyborders.version == "1.9.0") ''
      overlays/modifications.nix: nixpkgs now has JankyBorders ${prev.jankyborders.version},
      and the patches were written for 1.9.0. Drop each patch the new release
      fixes (bottom corners near rounded display corners, borders over Mission
      Control, borders over sheets), refresh the rest and update the version
      here (README.md,
      Update patched packages).
    '';
    prev.jankyborders.overrideAttrs (old: {
      patches = (old.patches or [ ]) ++ [
        ./patches/jankyborders/screen-corner-radii.patch
        ./patches/jankyborders/mission-control.patch
        ./patches/jankyborders/attached-sheets.patch
      ];
    });
}
