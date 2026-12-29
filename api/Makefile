COMPOSE := docker compose -f ../deployment/compose/compose.yaml
WITH_ENV := set -a; . ./.env; set +a;
export AQUA_TEST_DATABASE_URL ?= postgres://aqua:aqua-local@localhost:5432/aqua?sslmode=disable

.PHONY: up down migrate run check test

up: ## start PostgreSQL, Redis, the broker and the mail catcher, and wait until they work
	$(COMPOSE) up -d --wait postgres redis mosquitto mail

down: ## stop them; data is kept
	$(COMPOSE) down

.env:
	cp .env.example .env

migrate: .env ## bring the database up to date
	@$(WITH_ENV) go run ./cmd/migration

run: .env ## start the API
	@$(WITH_ENV) go run ./cmd/api

test: ## all tests; needs `make up`
	go test -race ./...

check: ## what must pass before a commit
	@test -z "$$(gofmt -l .)" || { gofmt -l .; echo "run gofmt -w ."; exit 1; }
	go vet ./...
	$(MAKE) test
