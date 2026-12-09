{ llm-agents }:
final: prev: {
  pi =
    let
      upstream = llm-agents.packages.${final.stdenv.hostPlatform.system}.pi;
      version = "1.9.0";
      src = final.runCommand "pi-src-with-lock" { } ''
        mkdir -p $out
        tar -xzf ${
          final.fetchurl {
            url = "https://registry.npmjs.org/@earendil-works/pi-coding-agent/-/pi-coding-agent-${version}.tgz";
            hash = "sha256-HnPYPov2mIeJOjvq/A5frPLyVHcvlxzTTqh2exkva90=";
          }
        } -C $out --strip-components=1
        rm -f $out/npm-shrinkwrap.json
        cp ${./pi/package-lock.json} $out/package-lock.json
      '';
    in
    assert final.lib.assertMsg (upstream.version == "1.8.0") ''
      overlays/modifications.nix: llm-agents.nix now has Pi ${upstream.version}.
      Delete the temporary 1.9.0 build here and overlays/pi/package-lock.json,
      check that oauth-expiry.patch still applies and update the version here
      (README.md, Update patched packages).
    '';
    upstream.overrideAttrs (old: {
      inherit version src;
      npmDeps = final.fetchNpmDeps {
        inherit src;
        name = "pi-${version}-npm-deps";
        hash = "sha256-A+2LJGFoDGbfBa3027oKF8/Tju39F3kf3WcrMQl22P0=";
        fetcherVersion = 2;
      };
      patches = (old.patches or [ ]) ++ [
        ./patches/pi/oauth-expiry.patch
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
