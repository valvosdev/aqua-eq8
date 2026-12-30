COMPOSE := docker compose -f ../deployment/compose/compose.yaml
WITH_ENV := set -a; . ./.env; set +a;
export AQUA_TEST_DATABASE_URL ?= postgres://aqua:aqua-local@localhost:5432/aqua?sslmode=disable
export AQUA_TEST_REDIS_ADDRESS ?= localhost:6379
export AQUA_TEST_MQTT_ADDRESS ?= localhost:8883
export AQUA_TEST_MQTT_CERTS ?= $(abspath ../deployment/compose/certs)

.PHONY: up down migrate run device simulator check test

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

device: .env ## add a device: make device ARGS="-email you@example.com -tenant 1 -device 1 -name Garden"
	@$(WITH_ENV) go run ./cmd/device $(ARGS)

simulator: .env ## a device without valves: make simulator ARGS="-tenant 1 -device 1"
	@$(WITH_ENV) go run ./cmd/simulator $(ARGS)

test: ## all tests; needs `make up`
	go test -race -p 4 ./... # more at once need too many database connections

check: ## what must pass before a commit
	@test -z "$$(gofmt -l .)" || { gofmt -l .; echo "run gofmt -w ."; exit 1; }
	go vet ./...
	$(MAKE) test
