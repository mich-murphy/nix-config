{
  lib,
  stdenvNoCC,
  fetchurl,
  testers,
}:
let
  version = "0.0.216";
  sources = {
    aarch64-darwin = {
      url = "https://github.com/namespacelabs/devbox/releases/download/v${version}/devbox_${version}_darwin_arm64.tar.gz";
      hash = "sha256-4hYMZeBxmU+JL6a3eQ2orVcRJVmRGgbGnFUDovPCYZs=";
    };
    x86_64-linux = {
      url = "https://github.com/namespacelabs/devbox/releases/download/v${version}/devbox_${version}_linux_amd64.tar.gz";
      hash = "sha256-w00j9Abdb41d65C3ZRlhhtSfXvAGBrWgf31b/o8yJwQ=";
    };
    aarch64-linux = {
      url = "https://github.com/namespacelabs/devbox/releases/download/v${version}/devbox_${version}_linux_arm64.tar.gz";
      hash = "sha256-RzXc/CfJjajbfFeijitS6rc1XE2fv48wilX8DbiTU28=";
    };
  };
  system = stdenvNoCC.hostPlatform.system;
in
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "namespace-devbox";
  inherit version;

  src = fetchurl (sources.${system} or (throw "namespace-devbox: unsupported system ${system}"));
  sourceRoot = ".";

  dontConfigure = true;
  dontBuild = true;
  dontFixup = true;

  installPhase = ''
    runHook preInstall
    install -Dm755 devbox $out/bin/devbox
    runHook postInstall
  '';
  passthru.tests.version = testers.testVersion {
    package = finalAttrs.finalPackage;
    command = "HOME=$TMPDIR devbox version";
  };

  meta = {
    description = "Namespace's CLI for managing Devboxes";
    homepage = "https://namespace.so/docs/devbox";
    license = lib.licenses.unfree;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
    platforms = builtins.attrNames sources;
    mainProgram = "devbox";
  };
})
