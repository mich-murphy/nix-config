{
  lib,
  stdenv,
  rustPlatform,
  fetchFromGitHub,
  git,
  ps,
  testers,
}:
let
  testsLinkingFakeHerdrThroughNonAsciiTempDir = [
    "a_failed_read_reports_herdrs_error_without_opening_a_review"
    "a_pane_with_nothing_on_it_fails_without_opening_a_review"
    "an_action_without_a_focused_pane_reads_nothing"
    "print_shows_the_focused_panes_cleaned_output_as_one_code_block"
    "the_review_pane_opens_on_the_output_and_sends_to_the_agent_that_produced_it"
  ];
  testsNeedingPseudoTerminalOrArgumentLimit = [
    "hangup::tests::a_terminal_reads_as_hung_up_only_after_its_other_end_closes"
    "hangup::tests::piped_stdin_is_passed_over_for_the_terminal"
    "hc::agent::tests::a_send_reaches_only_a_ready_agent_and_every_refusal_lets_the_review_copy_or_retry"
    "hc::command::tests::text_over_the_argument_limit_is_a_size_problem_not_a_missing_terminal"
  ];
  skip = map (test: "--skip=${test}");
in
rustPlatform.buildRustPackage (finalAttrs: {
  pname = "plannotator-tui";
  version = "0.27.1";

  src = fetchFromGitHub {
    owner = "plannotator";
    repo = "plannotator-tui";
    tag = "v${finalAttrs.version}";
    hash = "sha256-cp/vTUIcffnRft5mkewzY8Eao9fNnXDcAOz1ucjzcHA=";
  };

  patches = [
    ../../overlays/patches/plannotator-tui/colour-roles.patch
    ../../overlays/patches/plannotator-tui/border-role.patch
    ../../overlays/patches/plannotator-tui/review-syntax.patch
    ../../overlays/patches/plannotator-tui/grok-fixtures.patch
  ];

  cargoHash = "sha256-6DyATBcjDhkLfbcaObza8eF/PlU4v2ipDo8G4NJY3HY=";

  env = {
    CARGO_PROFILE_RELEASE_LTO = "false";
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS = "16";
  };

  cargoBuildFlags = [
    "-p"
    "plannotator-tui"
  ];
  cargoTestFlags = finalAttrs.cargoBuildFlags;

  preBuild = ''
    export LIBGIT2_NO_VENDOR=0
    unset LIBSQLITE3_SYS_USE_PKG_CONFIG
  '';

  nativeCheckInputs = [
    git
    ps
  ];
  preCheck = ''
    export HOME=$TMPDIR
  '';
  checkFlags =
    skip testsLinkingFakeHerdrThroughNonAsciiTempDir
    ++ lib.optionals stdenv.hostPlatform.isLinux (skip testsNeedingPseudoTerminalOrArgumentLimit);

  passthru.tests.version = testers.testVersion { package = finalAttrs.finalPackage; };

  meta = {
    description = "Annotate Markdown in the terminal, standalone and as a Herdr plugin";
    homepage = "https://github.com/plannotator/plannotator-tui";
    changelog = "https://github.com/plannotator/plannotator-tui/releases/tag/v${finalAttrs.version}";
    license = lib.licenses.mit;
    platforms = lib.platforms.darwin ++ lib.platforms.linux;
    mainProgram = "plannotator-tui";
  };
})
