set -e
export OMP_NUM_THREADS=2
for name in "$@"; do
  inkscape --export-filename="$DESIGN/review/$name.png" --export-width=1180 "$DESIGN/design/$name.svg" >"ink-$name.log" 2>&1
  echo "Rendered $name"
done
