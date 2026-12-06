.DEFAULT_GOAL := build

# Use the virtual environment after setup.
PYTHON ?= .venv/bin/python
# Use the system Python to create the virtual environment.
BOOTSTRAP_PYTHON ?= python3
# Read the Go version from the module file.
export GOTOOLCHAIN := go$(shell awk '/^go / {print $$2}' go.mod)
# Ignore any Go workspace above this checkout.
export GOWORK := off

.PHONY: setup build run sql app-sql stop test test-api test-staff-browser staff staff-accounts staff-samples workspace

# Check system tools before installing the pinned dependencies.
setup:
	$(BOOTSTRAP_PYTHON) tools/check_toolchain.py
	$(BOOTSTRAP_PYTHON) -m venv .venv
	.venv/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: -r requirements-dev.txt
	go mod download
	go mod verify
	npm --prefix staffweb ci --ignore-scripts --no-audit --no-fund
	npm --prefix workspace ci --ignore-scripts --no-audit --no-fund

# Stamp the Git commit in worktrees too. Add -dirty when the checkout has local changes.
build: staffweb/dist/index.html staffweb/dist/workspace/index.html
	@revision=$$(git rev-parse --verify HEAD) && dirty=$$(git status --porcelain) && \
	if [ -n "$$dirty" ]; then revision="$$revision-dirty"; fi && \
	CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false \
		-ldflags="-X main.revision=$$revision" -o bin/casebaton-migrate ./cmd/casebaton-migrate
	CGO_ENABLED=0 go build -tags staffui -mod=readonly -trimpath -buildvcs=false -o bin/casebaton-staff ./cmd/casebaton-staff

# Produce the staff files before Go embeds them. Vite gives each asset a content hash.
staffweb/dist/index.html: $(wildcard staffweb/src/*) staffweb/index.html staffweb/package-lock.json staffweb/vite.config.js staffweb/tsconfig.json
	npm --prefix staffweb run build

staffweb/dist/workspace/index.html: staffweb/dist/index.html $(shell find workspace/src site/src site/public -type f) workspace/index.html workspace/package-lock.json workspace/vite.config.ts workspace/tsconfig.json
	CASEBATON_LIVE=1 npm --prefix workspace run build -- --base /workspace/ --outDir ../staffweb/dist/workspace --emptyOutDir

# Keep the web process in the foreground. Ctrl+C stops the rehearsal.
staff: run
	$(PYTHON) tools/staff_rehearsal.py serve

staff-accounts: run
	$(PYTHON) tools/staff_rehearsal.py accounts

staff-samples: run
	$(PYTHON) tools/staff_rehearsal.py samples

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
	go vet -tags staffui -mod=readonly ./...
	npm --prefix staffweb test
	node --test workspace/test/*.test.mjs
	$(PYTHON) tools/dev_db.py test-migrator
	$(PYTHON) tools/check_schema.py
	$(PYTHON) tools/check_staff.py
	$(PYTHON) tools/check_claims.py
	$(PYTHON) tools/check_protocol.py
	$(PYTHON) tools/render_handbook.py --check

test-staff-browser: build
	$(PYTHON) tools/check_staff.py --browser

test-api: build
	$(PYTHON) tools/check_staff.py --contracts

# Every role's workspace on fictional records, with no backend.
workspace:
	cd workspace && npm ci && npm run dev
