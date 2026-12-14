.DEFAULT_GOAL := build

# Use the virtual environment after setup.
PYTHON ?= .venv/bin/python
# Use the system Python to create the virtual environment.
BOOTSTRAP_PYTHON ?= python3
# Read the Go version from the module file.
export GOTOOLCHAIN := go$(shell awk '/^go / {print $$2}' go.mod)
# Ignore any Go workspace above this checkout.
export GOWORK := off

.PHONY: help setup build run sql app-sql stop test test-go test-docs test-api test-backup-restore test-staff-browser staff staff-accounts staff-samples handbook workspace

# List the targets with their one-line descriptions.
help:
	@awk 'BEGIN {FS = ":.*## "} /^[a-z][a-z -]*:.*## / {printf "  %-20s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

# Check system tools before installing the pinned dependencies.
setup: ## Check native tools and install pinned Python, Go and npm dependencies
	$(BOOTSTRAP_PYTHON) tools/check_toolchain.py
	$(BOOTSTRAP_PYTHON) -m venv .venv
	.venv/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: -r requirements-dev.txt
	go mod download
	go mod verify
	npm --prefix staffweb ci --ignore-scripts --no-audit --no-fund
	npm --prefix workspace ci --ignore-scripts --no-audit --no-fund
	npm --prefix workspace/tools/openapi ci --ignore-scripts --no-audit --no-fund

# Stamp the Git commit in worktrees too. Add -dirty when the checkout has local changes.
build: staffweb/dist/index.html staffweb/dist/workspace/index.html ## Build bin/casebaton-migrate and bin/casebaton-staff
	@revision=$$(git rev-parse --verify HEAD) && dirty=$$(git status --porcelain) && \
	if [ -n "$$dirty" ]; then revision="$$revision-dirty"; fi && \
	CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false \
		-ldflags="-X main.revision=$$revision" -o bin/casebaton-migrate ./cmd/casebaton-migrate
	CGO_ENABLED=0 go build -tags staffui -mod=readonly -trimpath -buildvcs=false -o bin/casebaton-staff ./cmd/casebaton-staff

# Produce the staff files before Go embeds them. Vite gives each asset a content hash.
staffweb/dist/index.html: $(wildcard staffweb/src/*) staffweb/index.html staffweb/package-lock.json staffweb/vite.config.js staffweb/tsconfig.json
	npm --prefix staffweb run build

staffweb/dist/workspace/index.html: staffweb/dist/index.html $(shell find workspace/src workspace/public -type f) workspace/index.html workspace/package-lock.json workspace/vite.config.ts workspace/tsconfig.json workspace/tsconfig.desk.json
	CASEBATON_LIVE=1 npm --prefix workspace run build -- --base /workspace/ --outDir ../staffweb/dist/workspace --emptyOutDir

# Keep the web process in the foreground. Ctrl+C stops the rehearsal.
staff: run ## Serve the staff rehearsal at http://127.0.0.1:8090/staff
	$(PYTHON) tools/staff_rehearsal.py serve

staff-accounts: run ## Print the rehearsal sign-ins
	$(PYTHON) tools/staff_rehearsal.py accounts

staff-samples: run ## Write the next three numbered sample lists
	$(PYTHON) tools/staff_rehearsal.py samples

# Rebuild before applying the SQL embedded in the binary.
run: build ## Start this checkout's database and apply migrations
	$(PYTHON) tools/dev_db.py run

# Pass the target name so the script selects the schema owner or app user.
sql app-sql: ## Open psql as the schema owner (sql) or the runtime role (app-sql)
	$(PYTHON) tools/dev_db.py $@

# Stop only this checkout's local cluster and keep its data.
stop: ## Stop this checkout's database and keep its data
	$(PYTHON) tools/dev_db.py stop

# Build the migration binary for the schema checks and use fresh test clusters.
test: test-api ## Run API contracts, vet, Go, workspace tests, schema, protocol and docs
	go vet -tags staffui -mod=readonly ./...
	npm --prefix staffweb test
	node --test workspace/test/*.test.mjs
	$(PYTHON) tools/dev_db.py test-go
	$(PYTHON) tools/check_schema.py
	$(PYTHON) tools/check_claims.py
	$(PYTHON) tools/check_protocol.py
	$(MAKE) --no-print-directory test-docs

# The staff tests need a prepared rehearsal database, so check_staff.py runs them.
test-go: build ## Run the Go tests, including the staff API tests, on disposable clusters
	$(PYTHON) tools/dev_db.py test-go
	$(PYTHON) tools/check_staff.py

test-docs: ## Check the API reference against the routes and the handbook against its sources
	$(PYTHON) tools/check_docs.py
	$(PYTHON) tools/render_handbook.py --check

handbook: ## Rebuild docs/handbook.html and the diagrams after editing a chapter
	$(PYTHON) tools/render_handbook.py

test-staff-browser: build ## Exercise the shift, facility and staff workflows in Chrome
	CHROME_BIN="$${CHROME_BIN:-$$(command -v google-chrome || command -v chromium)}" node workspace/test/desk.mjs
	$(PYTHON) tools/check_staff.py --browser

test-api: build ## Check every staff API route and observed response against OpenAPI
	npm --prefix workspace run check:api
	workspace/node_modules/.bin/tsc --noEmit -p workspace/tsconfig.json
	workspace/node_modules/.bin/tsc -p workspace/tsconfig.desk.json
	$(PYTHON) -m unittest discover -s tools -p 'test_openapi_contract.py'
	$(PYTHON) tools/check_staff.py --contracts

test-backup-restore: build ## Restore encrypted PostgreSQL backups and reconcile lost effects locally
	$(PYTHON) tools/check_backup_restore.py

# Every role's workspace on fictional records, with no backend.
workspace: ## Run the standalone workspace demo with no backend
	cd workspace && npm ci && npm run dev
