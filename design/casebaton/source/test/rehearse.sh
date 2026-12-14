#!/usr/bin/env bash
# Capture the signed-in rehearsal on a clean archive without using checkout data.
set -euo pipefail
repo="$(cd "$1" && pwd)"
destination="$(realpath -m "$2")"
base=bf919dc701823ec9d08ded84b68db1477f82bf80
root="$(mktemp -d /tmp/cb-list-rehearsal-XXXXXXXX)"
trap 'rm -rf -- "$root"' EXIT
mkdir -p "$destination"
git -C "$repo" archive "$base" | tar -x -C "$root"
cd "$root"
for dir in staffweb workspace
do
  cmp "$dir/package-lock.json" "$repo/$dir/package-lock.json"
  cp -a "$repo/$dir/node_modules" "$dir/"
done
export GOTOOLCHAIN="go$(awk '/^go / {print $2}' go.mod)" GOWORK=off GOMAXPROCS=2
export CHROME_BIN="${CHROME_BIN:-$(command -v google-chrome)}"
export STAFF_SCREENSHOTS="$destination"
# A git archive has no .git directory. Use the archive revision in the same build flags.
make staffweb/dist/workspace/index.html
CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false -ldflags="-X main.revision=$base" -o bin/casebaton-migrate ./cmd/casebaton-migrate
CGO_ENABLED=0 go build -tags staffui -mod=readonly -trimpath -buildvcs=false -o bin/casebaton-staff ./cmd/casebaton-staff
make -o build test-staff-browser PYTHON="$repo/.venv/bin/python"
