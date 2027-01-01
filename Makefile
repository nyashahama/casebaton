.DEFAULT_GOAL := build

PYTHON ?= .venv/bin/python
BOOTSTRAP_PYTHON ?= python3
# Ignore any Go workspace above this checkout.
export GOWORK := off

.PHONY: help setup build run sql app-sql stop vet lint test test-go test-api test-backup-restore test-staff-browser staff staff-accounts staff-samples workspace

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*## "} /^[a-z][a-z -]*:.*## / {printf "  %-20s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

setup: ## Check native tools and install pinned Python, Go and npm dependencies
	$(BOOTSTRAP_PYTHON) tools/check_toolchain.py
	$(BOOTSTRAP_PYTHON) -m venv .venv
	.venv/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: -r requirements-dev.txt
	go mod download
	go mod verify
	npm --prefix workspace ci --ignore-scripts --no-audit --no-fund
	npm --prefix workspace/tools/openapi ci --ignore-scripts --no-audit --no-fund

build: workspace/dist/index.html ## Build bin/casebaton-migrate and bin/casebaton-staff
	@revision=$$(git rev-parse --verify HEAD) && dirty=$$(git status --porcelain) && \
	if [ -n "$$dirty" ]; then revision="$$revision-dirty"; fi && \
	CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false \
		-ldflags="-X main.revision=$$revision" -o bin/casebaton-migrate ./cmd/casebaton-migrate
	CGO_ENABLED=0 go build -tags staffui -mod=readonly -trimpath -buildvcs=false -o bin/casebaton-staff ./cmd/casebaton-staff

workspace/dist/index.html: $(shell find workspace/src workspace/public -type f) workspace/index.html workspace/package-lock.json workspace/vite.config.ts workspace/tsconfig.json workspace/tsconfig.desk.json
	CASEBATON_LIVE=1 npm --prefix workspace run build

staff: run ## Serve the staff rehearsal at http://127.0.0.1:8090/
	$(PYTHON) tools/staff_rehearsal.py serve

staff-accounts: run ## Print the rehearsal sign-ins
	$(PYTHON) tools/staff_rehearsal.py accounts

staff-samples: run ## Write the next three numbered sample lists
	$(PYTHON) tools/staff_rehearsal.py samples

run: build ## Start this checkout's database and apply migrations
	$(PYTHON) tools/dev_db.py run

sql app-sql: ## Open psql as the schema owner (sql) or the runtime role (app-sql)
	$(PYTHON) tools/dev_db.py $@

stop: ## Stop this checkout's database and keep its data
	$(PYTHON) tools/dev_db.py stop

vet: ## Run go vet across all packages
	go vet -tags staffui -mod=readonly ./...

lint: ## Run golangci-lint
	golangci-lint run --build-tags=staffui ./...

test: test-api vet ## Run API contracts, vet, Go, workspace tests, schema and protocol checks
	node --test workspace/test/*.test.mjs
	$(PYTHON) tools/dev_db.py test-go
	$(PYTHON) tools/check_schema.py
	$(PYTHON) tools/check_claims.py
	$(PYTHON) tools/check_protocol.py

test-go: build ## Run the Go tests, including the staff API tests, on disposable clusters
	$(PYTHON) tools/dev_db.py test-go
	$(PYTHON) tools/check_staff.py

test-staff-browser: build ## Exercise the desk, facility OIDC and staff workflows in Chrome
	CHROME_BIN="$${CHROME_BIN:-$$(command -v google-chrome || command -v chromium)}" node workspace/test/desk.mjs
	$(PYTHON) tools/check_staff.py --browser

test-api: build ## Check every staff API route and observed response against api/openapi.yaml
	npm --prefix workspace run check:api
	workspace/node_modules/.bin/tsc --noEmit -p workspace/tsconfig.json
	workspace/node_modules/.bin/tsc -p workspace/tsconfig.desk.json
	$(PYTHON) -m unittest discover -s tools -p 'test_openapi_contract.py'
	$(PYTHON) tools/check_staff.py --contracts

test-backup-restore: build ## Restore encrypted PostgreSQL backups and reconcile lost effects locally
	$(PYTHON) tools/check_backup_restore.py

workspace: ## Run the standalone workspace demo with no backend
	cd workspace && npm ci && npm run dev
