{ lib, llm-agents }:
rec {
  additions = import ./additions.nix;
  modifications = import ./modifications.nix { inherit llm-agents; };
  default = lib.composeManyExtensions [
    additions
    modifications
  ];
}
