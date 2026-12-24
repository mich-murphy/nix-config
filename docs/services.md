# Services and logs

This page explains how to update Moshi, download local models, and find
service logs.

## Moshi

Moshi runs as a user service on both hosts. To update
[`pkgs/moshi-hook`](../pkgs/moshi-hook/package.nix), change `version` and both
platform hashes to match the [Moshi Homebrew formula](https://github.com/rjyo/homebrew-moshi/blob/main/Formula/moshi-hook.rb).

Keep the executables that the agent hooks call at the following paths:

| Host | Hook executable |
| --- | --- |
| Mac | `~/Applications/Home Manager Apps/MoshiHook.app/Contents/MacOS/moshi-hook` |
| `dev-01` | `~/.local/libexec/moshi-hook` |

## Download local models

The [llama.cpp service](../hosts/mut1ny/llama.nix) starts the router at login.
It listens on `127.0.0.1:9931`, the default port of the pinned llama.cpp, and
`LLAMA_BASE_URL` points to the same address. The [model presets](../config/llama/models.ini) use paths relative
to `~/models`.

To restart the router, run
`launchctl kickstart -k gui/$(id -u)/org.nix-community.home.llama-server`.

Nix doesn't manage the model files. On a new Mac, run the following commands
in Bash, not Fish, to download the files and reload the router's model list:

```sh
hf=https://huggingface.co/unsloth
fetch() { curl -fL --create-dirs -C - -o ~/models/$1 "$hf/$2?download=true"; }
fetch qwen3.6-35b-a3b/Qwen3.6-35B-A3B-UD-Q5_K_XL.gguf Qwen3.6-35B-A3B-MTP-GGUF/resolve/main/Qwen3.6-35B-A3B-UD-Q5_K_XL.gguf
fetch qwen3.6-35b-a3b/mmproj-F16.gguf Qwen3.6-35B-A3B-MTP-GGUF/resolve/main/mmproj-F16.gguf
base=https://huggingface.co/ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF/resolve/ed59f92082b1e93c0e96d60a8b11aab089b52f09/IQ3_XXS
for shard in 00001 00002; do
  file=Qwen3.8-Flash-Next-GSQ-RCO-IQ3_XXS-$shard-of-00002.gguf
  curl -fL --retry 3 --create-dirs -C - -o ~/models/qwen3.8-flash-next/$file "$base/$file"
done
curl -fsS 'http://127.0.0.1:9931/models?reload=1' >/dev/null
```

## Find service logs

On the Mac, look for service logs at the following paths. Replace `USER_NAME`
with the Mac account name:

| Service | Log |
| --- | --- |
| yabai | `/tmp/yabai_USER_NAME.err.log` |
| skhd | `~/Library/Logs/skhd.log` |
| JankyBorders | `~/Library/Logs/borders/` |
| Moshi | `~/Library/Logs/moshi-hook.log` |
| llama-server | `~/Library/Logs/llama-server.log` |
| nixcache | `~/Library/Logs/nixcache.log` |
| herdr-load | `~/Library/Logs/herdr-load.log` |

`mo clean` can delete unprotected files in `~/Library/Logs`, even if a running
agent still has a file open. The [Mole module](../modules/home/mac/mole.nix)
adds enabled Home Manager launchd agents' standard output and error logs under
that directory to Mole's whitelist. A new agent's logs there are protected
without another edit. To change the Nix-managed whitelist, edit the module
instead of running `mo clean --whitelist`.
