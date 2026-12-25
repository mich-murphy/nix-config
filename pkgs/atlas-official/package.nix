{
  lib,
  stdenvNoCC,
  fetchurl,
  testers,
  atlas,
}:
let
  nixpkgsAtlasIsCommunitySource =
    (atlas ? vendorHash) && (atlas.meta.license or null) == lib.licenses.asl20;
  version = "1.4.0";
  sources = {
    aarch64-darwin = {
      url = "https://release.ariga.io/atlas/atlas-darwin-arm64-v${version}";
      hash = "sha256-twMjs09Bb61tZ1CIZE7Z/+4qbVdMgawGICo6Yp0JJ+A=";
    };
    x86_64-linux = {
      url = "https://release.ariga.io/atlas/atlas-linux-amd64-v${version}";
      hash = "sha256-zB7jA5I9JwRDFrDst9UG/8Vk9S3Y+WnHFkY1fbrTg3s=";
    };
  };
  system = stdenvNoCC.hostPlatform.system;
in
assert lib.assertMsg nixpkgsAtlasIsCommunitySource ''
  pkgs/atlas-official/package.nix: nixpkgs' atlas (${atlas.version or "unknown"}) is no
  longer the Apache-2.0 source build. Check whether it now ships Atlas's
  official binary (with `atlas login`); if so, switch
  modules/home/mac/packages.nix to pkgs.atlas, remove atlas-official from
  flake.nix, and delete pkgs/atlas-official. Otherwise update this assertion.
'';
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "atlas-official";
  inherit version;

  src = fetchurl (sources.${system} or (throw "atlas-official: unsupported system ${system}"));

  dontUnpack = true;
  dontConfigure = true;
  dontBuild = true;
  dontFixup = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 $src $out/bin/atlas
    runHook postInstall
  '';
  passthru.tests.version = testers.testVersion {
    package = finalAttrs.finalPackage;
    version = "v${version}";
    command = "HOME=$TMPDIR ATLAS_NO_UPDATE_NOTIFIER=1 atlas version";
  };

  meta = {
    description = "Atlas's official build, which can log in to Atlas Cloud";
    homepage = "https://atlasgo.io";
    license = lib.licenses.unfree;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
    platforms = builtins.attrNames sources;
    mainProgram = "atlas";
  };
})
