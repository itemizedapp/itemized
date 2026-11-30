.PHONY: test build docs-build docs-check docs-screenshots docs-a11y release-prepare release-check check

test:
	go vet ./...
	go test ./...
	cd web && npm test

build:
	cd web && npm run build
	go build ./cmd/itemized

docs-build:
	cd web && npm run docs:build

docs-check:
	cd web && npm run docs:check

docs-screenshots:
	cd web && npm run docs:screenshots

docs-a11y:
	cd web && npm run docs:a11y

release-prepare:
	@if [ -z "$(VERSION)" ]; then echo "usage: make release-prepare VERSION=x.y.z" >&2; exit 1; fi
	go run ./scripts/release --version "$(VERSION)" $(if $(DATE),--date "$(DATE)",)

release-check:
	go run ./scripts/release --check

check: docs-check release-check test