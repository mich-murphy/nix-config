record() {
  { printf '%s\0' "$@"; printf '\n'; } >>"$RUNNER_TEMP/calls"
}

nix() {
  record "$@"
  case $1 in
    eval)
      if [[ $3 == .#checks.* ]]; then
        printf '%s' "$CHECKS"
      else
        printf '%s' "$PROFILE"
      fi
      ;;
    build)
      if [[ $2 == --out-link ]]; then
        ln -sfn "$PROFILE" "$3"
      elif [[ $2 == --no-link ]]; then
        printf '%s' "$OUTPUT"
      fi
      ;;
    shell)
      [[ -f ${9#-F } ]] || return 99
      ;;
    copy|store) ;;
    *) return 98 ;;
  esac
  if [[ $1 == "$FAIL" ]]; then return "$CODE"; fi
  return 0
}

git() {
  record git "$@"
  if [[ -n $TIP ]]; then printf '%s\trefs/heads/main\n' "$TIP"; fi
  if [[ $FAIL == git ]]; then return "$CODE"; fi
  if [[ -z $TIP && $2 == --exit-code ]]; then return 2; fi
  return 0
}

nohup() { :; }
sleep() { :; }
kill() { record kill "$@"; }
curl() {
  record probe "$@"
  probes=$(( ${probes:-0} + 1 ))
  [[ $probes == "$READY" ]]
}
