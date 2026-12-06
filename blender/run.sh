#!/usr/bin/env bash
# Run a Blender script headless from WSL: blender/run.sh script.py [args...]
# Path-like args (containing '/') are converted to Windows paths.
BLENDER="${BLENDER:-/mnt/c/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
script="$1"; shift
args=()
for x in "$@"; do
  if [[ "$x" == */* ]]; then mkdir -p "$(dirname "$x")"; args+=("$(wslpath -w "$(dirname "$x")")\\$(basename "$x")"); else args+=("$x"); fi
done
if [[ "$BLENDER" == *.exe ]]; then script="$(wslpath -w "$script")"; fi
"$BLENDER" -b --factory-startup --python-exit-code 1 -P "$script" -- "${args[@]}"
