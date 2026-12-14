#!/usr/bin/env bash
# The logo artwork is outlined. No installed fonts are needed.
set -euo pipefail
d="${DESIGN:-..}/identity"
mkdir -p "$d/png"
render() {
  inkscape "$d/logo/$1.svg" --export-width="$2" --export-filename="$d/png/$1-$2.png"
}
for variant in ink paper black white; do
  render "symbol-$variant" 512
  render "signature-$variant" 1600
done
for tone in ink paper; do
  render "avatar-$tone" 1024
  for size in 16 24 32 48 180; do render "symbol-$tone" "$size"; done
done
render wordmark 1600
