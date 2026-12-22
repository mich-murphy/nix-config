{
  lib,
  stdenvNoCC,
  fetchurl,
  testers,
}:
let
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
