final: prev: {
  bun =
    assert final.lib.assertMsg (final.lib.versionOlder prev.bun.version "1.5.0") ''
      overlays/modifications.nix: nixpkgs now has Bun ${prev.bun.version}, so the
      1.5.0 override is no longer needed. Delete the bun entry here
      (docs/update.md, Update patched packages).
    '';
    prev.bun.overrideAttrs (
      finalAttrs: old:
      let
        source =
          target: hash:
          final.fetchurl {
            url = "https://github.com/oven-sh/bun/releases/download/bun-v${finalAttrs.version}/bun-${target}.zip";
            inherit hash;
          };
      in
      {
        version = "1.5.0";
        __intentionallyOverridingVersion = true;
        passthru = old.passthru // {
          sources = {
            aarch64-darwin = source "darwin-aarch64" "sha256-8ZTCyXwYzzseVbW+hrzG8x2PthThltomaYbfRAJ+bmc=";
            aarch64-linux = source "linux-aarch64" "sha256-JPAjC8twdHz0iSAZeiK6TgV9Z2NjgaOnZLanf3Bi8Vk=";
            x86_64-linux = source "linux-x64-baseline" "sha256-leV+7L4V1FcLA1O60Onu4zZWyKTlM67oZ3ga2+LacB0=";
          };
        };
      }
    );
  gfxstream =
    assert final.lib.assertMsg (!final.lib.hasInfix "MacNative.m" (prev.gfxstream.postPatch or "")) ''
      overlays/modifications.nix: nixpkgs now patches MacNative.m in gfxstream, as in
      https://github.com/NixOS/nixpkgs/pull/607718. Delete the gfxstream entry here
      (docs/update.md, Remove the gfxstream override).
    '';
    prev.gfxstream.overrideAttrs (old: {
      postPatch =
        (old.postPatch or "")
        + final.lib.optionalString final.stdenv.hostPlatform.isDarwin ''
          substituteInPlace host/gl/glestranslator/EGL/MacNative.m \
            --replace-fail 'IOSurfaceRef* surface = (IOSurfaceRef*)iosurface;' 'IOSurfaceRef surface = (IOSurfaceRef)iosurface;'
        '';
    });
  jankyborders =
    assert final.lib.assertMsg (prev.jankyborders.version == "1.9.0") ''
      overlays/modifications.nix: nixpkgs now has JankyBorders ${prev.jankyborders.version},
      and the patches were written for 1.9.0. Drop each patch the new release
      fixes (bottom corners near rounded display corners, borders over Mission
      Control, borders over sheets, full-window buffers), refresh the rest and
      update the version here (docs/update.md, Update patched packages).
    '';
    prev.jankyborders.overrideAttrs (old: {
      patches = (old.patches or [ ]) ++ [
        ./patches/jankyborders/screen-corner-radii.patch
        ./patches/jankyborders/mission-control.patch
        ./patches/jankyborders/attached-sheets.patch
        ./patches/jankyborders/border-strips.patch
      ];
    });
}
