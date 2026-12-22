{
  lib,
  stdenvNoCC,
  fetchurl,
  testers,
}:
stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "skhd-zig";
  version = "0.2.4";

  src = fetchurl {
    url = "https://github.com/jackielii/skhd.zig/releases/download/v${finalAttrs.version}/skhd-arm64-macos.tar.gz";
    hash = "sha256-lL9zNnfSlp0+7c9BYSyhhWgGDj+ToB9T5GoHmja86/0=";
  };
  sourceRoot = ".";

  dontConfigure = true;
  dontBuild = true;
  dontFixup = true;

  installPhase = ''
    runHook preInstall
    mkdir -p $out/Applications $out/bin
    cp -R skhd.app $out/Applications/
    ln -s ../Applications/skhd.app/Contents/MacOS/skhd $out/bin/skhd
    runHook postInstall
  '';

  passthru.tests.version = testers.testVersion {
    package = finalAttrs.finalPackage;
    version = "v${finalAttrs.version}";
    command = "HOME=$TMPDIR skhd --version";
  };

  meta = {
    description = "Hotkey daemon for macOS, compatible with skhd's configuration";
    homepage = "https://github.com/jackielii/skhd.zig";
    license = lib.licenses.mit;
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
    platforms = [ "aarch64-darwin" ];
    mainProgram = "skhd";
  };
})
