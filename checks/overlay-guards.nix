{ lib, pkgs }:
let
  overlay = import ../overlays/modifications.nix;
  apply =
    isDarwin:
    overlay {
      inherit lib;
      stdenv.hostPlatform = { inherit isDarwin; };
      fetchurl = lib.id;
    };
  bun =
    version:
    (apply true {
      bun = {
        inherit version;
        overrideAttrs = f: lib.fix (self: f self { passthru.keep = true; });
      };
    }).bun;
  borders =
    version:
    (apply true {
      jankyborders = {
        inherit version;
        overrideAttrs = f: f { patches = [ "upstream" ]; };
      };
    }).jankyborders;
  gfx =
    isDarwin: old:
    (apply isDarwin {
      gfxstream = old // {
        overrideAttrs = f: f old;
      };
    }).gfxstream.postPatch;
  rejects = value: !(builtins.tryEval value).success;
  pinned = bun "1.4.99";
  targets = {
    aarch64-darwin = "darwin-aarch64";
    aarch64-linux = "linux-aarch64";
    x86_64-linux = "linux-x64-baseline";
  };
  upstream.postPatch = "touch upstream-hook\n";
in
assert rejects (bun "1.5.0") && rejects (bun "1.6.0");
assert pinned.version == "1.5.0" && pinned.passthru.keep;
assert
  lib.mapAttrs (_: source: source.url) pinned.passthru.sources == lib.mapAttrs (
    _: target: "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-${target}.zip"
  ) targets;
assert rejects (borders "1.8.9") && rejects (borders "1.9.1");
assert
  map baseNameOf (borders "1.9.0").patches == [
    "upstream"
    "screen-corner-radii.patch"
    "mission-control.patch"
    "attached-sheets.patch"
    "border-strips.patch"
  ];
assert rejects (gfx true { postPatch = "patch MacNative.m"; });
assert gfx false upstream == upstream.postPatch;
assert gfx false { } == "";
pkgs.runCommand "overlay-guards" { } ''
  file=host/gl/glestranslator/EGL/MacNative.m
  mkdir -p "$(dirname "$file")"
  echo 'IOSurfaceRef* surface = (IOSurfaceRef*)iosurface;' > "$file"
  ${gfx true upstream}
  test -e upstream-hook
  grep -Fx 'IOSurfaceRef surface = (IOSurfaceRef)iosurface;' "$file"
  if ( ${gfx true { }} ); then
    echo 'gfxstream substitution accepted an already fixed source' >&2
    exit 1
  fi
  touch "$out"
''
