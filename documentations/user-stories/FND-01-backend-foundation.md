# FND-01: Backend foundation and local environment

> **Plane:** VLS-9 · priority: high · labels: foundation, area/api

**As a** developer, **I want** to start the whole backend on my laptop with one command and build on a sound base, **so that** features
like registration can be written and tested without a cluster.

## Scope

In:

- Local PostgreSQL, Redis, MQTT broker and mail catcher.
- Database migrations.
- The known faults in the current API skeleton.
- Health checks, and a test set-up with a real database.

Out:

- Any feature. Tables arrive with the story that needs them.
- The MQTT gateway and the simulated device.
- Images, Helm and builds on GitHub (FND-03, FND-04).

## Acceptance criteria

1. **One command.** Given a fresh clone with Docker and Go installed, when I follow the README, then the services start with
   `docker compose up -d`, the API starts, and `/health` answers `200`. No private address or hand-made secret is needed.
2. **Migrations.** Given an empty database, when I run the migration program, then all numbered SQL files are applied in order and
   recorded. Running it again changes nothing.
3. **Failed migration.** Given a broken SQL file, when I run the program, then that file has no partial effect and the program exits with
   an error.
4. **Ready or not.** Given that PostgreSQL or Redis is down, then `/ready` answers `503` naming which one, while `/health` stays `200`.
   A broker outage is reported but doesn't make the API unready, because sign-in works without it.
5. **Honest errors.** Given a missing token or an unknown address, then the API answers `401` or `404`, not `500`, in the documented
   error shape.
6. **Clear start failure.** Given a required setting is missing, when the API starts, then it stops and names that setting without
   printing any value.
7. **Clean checks.** Then `gofmt -l .`, `go vet ./...` and `go test -race ./...` pass.
8. **Clean stop.** Given requests in progress, when the API is told to stop, then it finishes them within 10 seconds and closes its
   connections.

## Tasks

- [x] `deployment/compose/compose.yaml` for local work: PostgreSQL, Redis, Mosquitto with generated test certificates, a mail catcher
- [x] `.env.example` with every setting explained; `.env` ignored by git
- [x] `cmd/migration` with a table of applied files and a lock, so two runs can't collide
- [x] Move `BaseEntity` out of storage and `AppError` out of the HTTP package; add `code` and extra fields to errors
- [x] Error handler that keeps the status of Echo's own errors
- [x] Fix the `go vet` failure in `internal/server/server.go`
- [x] Default the database host to `localhost`; run `go mod tidy`
- [x] Redis connection; `/ready`
- [x] Structured logs with the correlation id
- [x] Test helper that gives each test its own database
- [x] API README: start, test, migrate

## Depends on

- Nothing. This is the first item to build.
