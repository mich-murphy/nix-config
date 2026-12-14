{
  lib,
  stdenvNoCC,
  fetchurl,
  testers,
}:
let
  version = "0.8.1";
  sources = {
    aarch64-darwin = {
      url = "https://github.com/antithesishq/bombadil/releases/download/v${version}/bombadil-aarch64-darwin";
      hash = "sha256-nsui6SRhLkA3AZdVgOH2G0yuHiwVIaqjpNZcL/2njYk=";
    };
    x86_64-linux = {
      url = "https://github.com/antithesishq/bombadil/releases/download/v${version}/bombadil-x86_64-linux";
      hash = "sha256-Wndv9Hv3QI3aOHir0TuOd1e98F7DpySfy5W5dkGBAj8=";
    };
  };
  system = stdenvNoCC.hostPlatform.system;
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "bombadil";
  inherit version;

  src = fetchurl (sources.${system} or (throw "bombadil: unsupported system ${system}"));

  dontUnpack = true;
  dontConfigure = true;
  dontBuild = true;
  dontFixup = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 $src $out/bin/bombadil
    runHook postInstall
  '';

  passthru.tests.version = testers.testVersion {
    package = finalAttrs.finalPackage;
  };

  meta = {
    description = "Property-based testing for web and terminal UIs";
    homepage = "https://github.com/antithesishq/bombadil";
    license = lib.licenses.mit;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
    platforms = builtins.attrNames sources;
    mainProgram = "bombadil";
  };
})
