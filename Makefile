.DEFAULT_GOAL := build

PYTHON ?= .venv/bin/python
BOOTSTRAP_PYTHON ?= python3
export GOTOOLCHAIN := go$(shell awk '/^go / {print $$2}' go.mod)
export GOWORK := off

.PHONY: setup build run sql app-sql stop test

setup:
	$(BOOTSTRAP_PYTHON) tools/check_toolchain.py
	$(BOOTSTRAP_PYTHON) -m venv .venv
	.venv/bin/python -m pip install --disable-pip-version-check --require-hashes --only-binary=:all: -r requirements-dev.txt
	go mod download
	go mod verify

build:
	@revision=$$(git rev-parse --verify HEAD) && dirty=$$(git status --porcelain) && \
	if [ -n "$$dirty" ]; then revision="$$revision-dirty"; fi && \
	CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=false \
		-ldflags="-X main.revision=$$revision" -o bin/casebaton-migrate ./cmd/casebaton-migrate

run: build
	$(PYTHON) tools/dev_db.py run

sql app-sql:
	$(PYTHON) tools/dev_db.py $@

stop:
	$(PYTHON) tools/dev_db.py stop

test: build
	go vet -mod=readonly ./...
	$(PYTHON) tools/dev_db.py test-migrator
	$(PYTHON) tools/check_schema.py
	$(PYTHON) tools/check_claims.py
	$(PYTHON) tools/check_protocol.py
	$(PYTHON) tools/render_handbook.py --check
