# Backend architecture

Legend: 🟢 exists today · 🟣 new, to be built

One Go service in `api/`: Echo v5 for HTTP, uber/fx for wiring, GORM on PostgreSQL, Redis, and an MQTT client. It is a single
deployable with clear modules inside; nothing here needs separate services yet.

## Layers

```mermaid
flowchart TD
    H["Delivery<br/>internal/http/v1, internal/mqtt"] --> U["Use cases<br/>internal/usecases"]
    U --> D["Domain<br/>internal/domain"]
    S["Storage<br/>internal/storage"] --> D
    I["Infrastructure<br/>infrastructure/"] --> S
```

| Folder | Holds | Rule |
| --- | --- | --- |
| `internal/domain/` 🟢 | Entities and their rules | Imports no other layer |
| `internal/usecases/` 🟢 | One package per area; the interfaces it needs | No HTTP or MQTT types |
| `internal/storage/` 🟢 | Repositories (Postgres), pub/sub and limits (Redis) | |
| `internal/http/v1/` 🟢 | Handlers: read the request, call a use case, shape the answer | No business rules |
| `internal/mqtt/` 🟣 | Gateway: topics, payloads, connection, per-device queues | The only code that knows topic names |
| `infrastructure/` 🟢 | Config, database, middleware, errors | |
| `migrations/` 🟣 | Numbered SQL files, run by `cmd/migration` | No GORM AutoMigrate |

## Modules

| Module | Does | First story |
| --- | --- | --- |
| `authentication` 🟢 basic | Register, verify, login, refresh, logout, reset | US-01 to US-03 |
| `account` 🟣 | Accounts, members, roles | US-01 |
| `mailer` 🟣 | Sends codes. One interface with Brevo, SMTP and console versions ([email](deployment.md#email)) | US-01 |
| `device` 🟣 | Devices, zones, settings, claiming | Later |
| `command` 🟣 | Validates, stores, sends and settles commands | Later |
| `schedule` 🟣 | Stores and syncs schedules | Later |
| `realtime` 🟣 | Redis to SSE | Later |

## REST API

Base path `/api/v1`. JSON in `snake_case`, times in UTC (RFC 3339), ids are UUIDs.

| Method and path | Access | Story |
| --- | --- | --- |
| `POST /auth/register` | Public | US-01 |
| `POST /auth/verify` | Verification token | US-01 |
| `POST /auth/resend` | Verification token | US-01 |
| `POST /auth/login` | Public | US-02 |
| `POST /auth/refresh` | Refresh token | US-02 |
| `POST /auth/logout` | Refresh token | US-02 |
| `GET /me` | Signed in | US-02 |
| `POST /auth/password/forgot` | Public | US-03 |
| `POST /auth/password/forgot/verify` | Public | US-03 |
| `POST /auth/password/reset` | Reset token | US-03 |
| `GET /devices`, `GET /devices/{id}` | Member | Later |
| `POST /devices/{id}/zones/{n}/commands` | Owner, operator | Later |
| `POST /devices/{id}/stop` | Owner, operator | Later |
| `GET /commands/{id}` | Member | Later |
| `GET`, `PUT /devices/{id}/schedules/{slot}` | Member reads; owner, operator writes | Later |
| `GET /stream` | Signed in | Later |

### Errors

```json
{ "error": "Too many attempts. Try again later.", "code": "account_locked", "retry_after_seconds": 840 }
```

`code` is stable, and the apps act on it. `error` is for people and may change. Status codes: 400 invalid input, 401 not signed in,
403 not allowed, 404 not found **or not yours**, 409 conflict, 423 locked, 429 too many requests.

## Database

```mermaid
erDiagram
    users ||--o{ account_members : "belongs through"
    accounts ||--o{ account_members : has
    users ||--o{ refresh_tokens : has
    accounts ||--o{ devices : owns
    devices ||--o{ zones : has
    devices ||--o{ schedules : has
    schedules ||--o{ schedule_steps : has
    devices ||--o{ commands : receives
    devices ||--o{ device_events : reports
```

| Table | Main columns |
| --- | --- |
| `users` | `name`, `email` (lower case, unique), `password_hash`, `status`, `email_verified_at`, `failed_login_count`, `locked_until`, `password_changed_at`, `sessions_revoked_at`, `last_login_at`, and the code columns in US-01 |
| `accounts` | `name`, `timezone` |
| `account_members` | `account_id`, `user_id`, `role` (`OWNER`, `OPERATOR`, `VIEWER`); unique per pair |
| `refresh_tokens` | `user_id`, `family_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at` |
| `devices` | `account_id`, `mqtt_tenant_id`, `mqtt_device_id`, `name`, `firmware`, `online`, `last_seen_at`, `config_version` |
| `zones` | `device_id`, `number` (1–8), `name`, `state`, `is_master`, `max_seconds` |
| `schedules` | `device_id`, `slot` (0–3), `name`, `is_active`, `start_time`, `interval_seconds`, `synced_at` |
| `schedule_steps` | `schedule_id`, `position`, `zone_number`, `seconds` |
| `commands` | `device_id`, `user_id`, `kind`, `payload`, `status`, `sent_at`, `settled_at`, `reason` |
| `device_events` | `device_id`, `kind`, `zone_number`, `source`, `at` |

Changes to the current `User` entity: `TenantID` and `Role` move to `account_members`, and `FirstName` with `LastName` becomes
`name`. No migration has ever run in this repo, so the first one creates the new shape.

Devices keep the ids already flashed on them (`mqtt_tenant_id`, `mqtt_device_id`), separate from our UUIDs.

## Commands: concurrent and fast

```mermaid
stateDiagram-v2
    [*] --> pending: saved
    pending --> sent: broker accepted
    pending --> failed: broker unreachable
    sent --> acknowledged: device accepted
    sent --> failed: rejected, or no answer in 5 s
    acknowledged --> done: state matches
    acknowledged --> failed: state never matched
    done --> [*]
    failed --> [*]
```

- **One MQTT connection per API replica**, opened at start and kept. Opening one per command would add a TLS handshake each time.
- **One ordered queue per device**, each with its own goroutine, created on demand and closed when idle. "On" then "off" stays in
  order for one device, while different devices run in parallel. A slow device never holds up another.
- **A full queue answers `429`** instead of growing without limit.
- **HTTP doesn't wait for the device.** It answers `202` once the broker has the message.
- **Order across replicas:** a short Redis lock per device covers save and publish, so two replicas can't swap two commands.
- **Incoming messages** use a shared subscription, so each is handled by one replica. That needs MQTT 5 on the API's connection;
  Mosquitto 2.0 supports it, and devices stay on 3.1.1. Two replicas may then see one device's messages out of order, so the write
  to `zones` checks `seq`.
- **Repeats are safe:** a client may send an `Idempotency-Key` header, and the same key returns the same command.

| Target (proposed, to be measured) | Value |
| --- | --- |
| Request received → broker has the command | p95 under 300 ms |
| Device state received → on the user's screen | p95 under 500 ms |
| Commands in parallel, different devices | 200 per second on one replica |

## Live updates

`GET /api/v1/stream` is a Server-Sent Events stream for the caller's account.

| Event | Data |
| --- | --- |
| `snapshot` | Devices and zones, sent first on every connection |
| `device` | Online or offline, last seen |
| `zone` | Device, zone, state, end time |
| `command` | Command id and status |
| `ping` | Every 25 s, so clients and proxies know it is alive |

The replica that receives a device message writes PostgreSQL, then publishes to Redis `account:{id}`. Every replica passes it to
the streams it holds. A lost message is repaired by the next snapshot. The server ends each stream after 10 minutes and the client
reconnects with a fresh token.

## Existing faults

The first belongs to US-02, the rest to FND-01.

| Where | Problem |
| --- | --- |
| `internal/http/v1/authentication.go:59` | `time.Hour * TokenExpiry` multiplies two durations and overflows, so expiry is a meaningless time |
| `infrastructure/http/errorHandler.go` | Echo's own errors, such as 401 and 404, are answered as 500 |
| `internal/server/server.go:57` | `go vet` fails: the logger gets an error where it needs a key and value |
| `internal/domain/user/user.go` | The domain imports the storage layer. Move `BaseEntity` out of storage |
| `internal/usecases/authentication/errors.go` | Use cases import the HTTP package for errors. Move `AppError` to `infrastructure` |
| `infrastructure/config/config.go` | The default database host is a private LAN address. Default to `localhost` |
| `go.mod` | Libraries in direct use are marked indirect. Run `go mod tidy` |

## Quality bar

- Use cases have unit tests with an injected clock. Storage tests run on a real PostgreSQL.
- `gofmt -l .`, `go vet ./...` and `go test -race ./...` are clean before a commit.
- Logs are structured and carry the correlation id. They never hold passwords, codes, tokens or email addresses.
- Nothing of our own hosting is fixed in the code: addresses, providers and limits are settings.
- `/health` says the process is alive; `/ready` 🟣 also checks PostgreSQL, Redis and the broker.
