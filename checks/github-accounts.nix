{
  host,
  home,
  pkgs,
}:
let
  key = name: "${home.home.homeDirectory}/.ssh/${name}.pub";
in
pkgs.runCommand "${host}-github-accounts" { nativeBuildInputs = [ pkgs.openssh ]; } ''
  export HOME=$TMPDIR
  expect() {
    want=$1
    shift
    got=$(ssh -F ${home.home-files}/.ssh/config -T -G "$@" \
      | grep -E '^(controlmaster|identitiesonly|identityfile) ' | sort | paste -sd ' ' -)
    if [ "$got" != "$want" ]; then
      echo "ssh -G $*: got '$got', want '$want'"
      exit 1
    fi
  }
  personal="controlmaster false identitiesonly yes identityfile ${key "github"} identityfile none"
  work="controlmaster false identitiesonly yes identityfile ${key "github_bc"} identityfile none"
  expect "$personal" github.com
  expect "$personal" ssh.github.com
  expect "$work" -P github-bc github.com
  expect "$work" -P github-bc ssh.github.com
  expect "controlmaster false identitiesonly yes identityfile none" example.org
  touch "$out"
''
