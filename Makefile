.DEFAULT_GOAL := build

# Use the virtual environment after setup.
PYTHON ?= .venv/bin/python
# Use the system Python to create the virtual environment.
BOOTSTRAP_PYTHON ?= python3
# Read the Go version from the module file.
export GOTOOLCHAIN := go$(shell awk '/^go / {print $$2}' go.mod)
# Ignore any Go workspace above this checkout.
export GOWORK := off

.PHONY: setup build run sql app-sql stop test

# Check system tools before installing the pinned dependencies.
setup:
	$(BOOTSTRAP_PYTHON) tools/check_toolchain.py
	$(BOOTSTRAP_PYTHON) -m venv .venv
	.venv/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: -r requirements-dev.txt
	go mod download
	go mod verify

# Stamp the Git commit in worktrees too. Add -dirty when the checkout has local changes.
build:
	@revision=$$(git rev-parse --verify HEAD) && dirty=$$(git status --porcelain) && \
	if [ -n "$$dirty" ]; then revision="$$revision-dirty"; fi && \
	CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false \
		-ldflags="-X main.revision=$$revision" -o bin/casebaton-migrate ./cmd/casebaton-migrate

# Rebuild before applying the SQL embedded in the binary.
run: build
	$(PYTHON) tools/dev_db.py run

# Pass the target name so the script selects the schema owner or app user.
sql app-sql:
	$(PYTHON) tools/dev_db.py $@

# Stop only this checkout's local cluster and keep its data.
stop:
	$(PYTHON) tools/dev_db.py stop

# Build the migration binary for the schema checks and use fresh test clusters.
test: build
	go vet -mod=readonly ./...
	$(PYTHON) tools/dev_db.py test-migrator
	$(PYTHON) tools/check_schema.py
	$(PYTHON) tools/check_claims.py
	$(PYTHON) tools/check_protocol.py
	$(PYTHON) tools/render_handbook.py --check
