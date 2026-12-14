#!/usr/bin/env bash
set -euo pipefail
export OMP_NUM_THREADS=2
root="${DESIGN:-..}"
for name in "$@"; do
  inkscape --export-filename="$root/review/$name.png" --export-width=1180 "$root/identity/drawings/$name.svg"
  echo "Rendered $name"
done
