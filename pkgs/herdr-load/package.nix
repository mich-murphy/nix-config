{
  lib,
  rustPlatform,
  runCommand,
  cargo,
  rustfmt,
  clippy,
}:
let
  manifest = (lib.importTOML ./Cargo.toml).package;
in
rustPlatform.buildRustPackage (finalAttrs: {
  pname = manifest.name;
  inherit (manifest) version;

  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.unions [
      ./Cargo.toml
      ./Cargo.lock
      ./src
    ];
  };
  cargoLock.lockFile = ./Cargo.lock;

  passthru.tests = {
    fmt =
      runCommand "${finalAttrs.pname}-fmt"
        {
          nativeBuildInputs = [
            cargo
            rustfmt
          ];
        }
        ''
          cargo fmt --manifest-path ${finalAttrs.src}/Cargo.toml --check
          touch $out
        '';

    clippy = finalAttrs.finalPackage.overrideAttrs (old: {
      pname = "${old.pname}-clippy";
      nativeBuildInputs = (old.nativeBuildInputs or [ ]) ++ [ clippy ];
      doCheck = false;
      dontFixup = true;
      buildPhase = ''
        runHook preBuild
        cargo clippy --all-targets --offline -- -D warnings
        runHook postBuild
      '';
      installPhase = ''
        runHook preInstall
        touch $out
        runHook postInstall
      '';
    });

    test = finalAttrs.finalPackage;
  };

  meta = {
    inherit (manifest) description;
    mainProgram = "herdr-load";
    platforms = lib.platforms.darwin;
  };
})
