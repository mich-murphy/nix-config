record() {
  { printf '%s\0' "$@"; printf '\n'; } >>"$ROOT/calls"
}

case ${0##*/} in
  herdr)
    record herdr "$@"
    case "$*" in
      'integration status') printf '%s\n' "$(<"$ROOT/herdr-status")" ;;
      'plugin list --json --plugin annotate') printf '%s\n' "$(<"$ROOT/plugin-status")" ;;
      'integration install '*)
        if [[ $3 == antigravity-cli && ! -d $HOME/.gemini/config ]]; then record missing-gemini-directory; fi
        [[ ! -f $ROOT/fail ]]
        ;;
      'plugin link '*) [[ ! -f $ROOT/fail ]] ;;
      *) exit 97 ;;
    esac
    ;;
  moshi-hook)
    record moshi "$0" "${MOSHI_HOOK_SKIP_FIRST_RUN:-}" "$@"
    case "$*" in
      'status --json') printf '%s\n' "$(<"$ROOT/moshi-status")" ;;
      'install --target '*) [[ ! -f $ROOT/fail ]] ;;
      *) exit 97 ;;
    esac
    ;;
  sleep) record sleep "$@" ;;
  install)
    record copy "$@"
    [[ $# == 5 && $4 == "$ROOT/bin/moshi-hook" && $5 == "$HOME/.local/libexec/moshi-hook" ]] || exit 97
    exec "$GNU_INSTALL" "$@"
    ;;
esac
