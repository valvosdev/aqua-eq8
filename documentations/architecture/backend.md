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
| `internal/mqtt/` 🟢 | Gateway: topics, payloads, connection, events | The only code that knows topic names |
| `infrastructure/` 🟢 | Config, database, middleware, errors | |
| `migrations/` 🟢 | Numbered SQL files, run by `cmd/migration` | No GORM AutoMigrate |

## Modules

| Module | Does | First story |
| --- | --- | --- |
| `authentication` 🟢 | Register, verify, login, refresh, logout, reset | US-01 to US-03 |
| `account` 🟢 basic | Accounts, members, roles | US-01 |
| `mailer` 🟢 | Sends codes and the "password changed" notice. One interface with Brevo, SMTP and console versions ([email](deployment.md#email)) | US-01 |
| `watering` 🟢 | Reads devices and zones; validates, stores, sends and settles commands; closes zones on time; stores and syncs schedules | US-05, US-09 |
| `pairing` 🟢 | Adds an account's controller, and says what the app must tell it during setup. `cmd/device` still adds one by hand | US-12 |
| `locations` 🟢 | Places with a time zone, and which controller is where | US-14 |
| `device` 🟣 | Settings | Later |
| `realtime` 🟢 | Changes through Redis to the open streams | US-06 |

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
| `GET /devices`, `GET /devices/{id}` | Member | US-05 |
| `POST /devices`, `POST /devices/{id}/setup` | Owner | US-12 |
| `GET /locations`, `GET /time-zones` | Member | US-14 |
| `POST /locations`, `PUT /locations/{id}`, `DELETE /locations/{id}` | Owner | US-14 |
| `PUT /devices/{id}/location` | Owner | US-14 |
| `POST /devices/{id}/zones/{n}/commands` | Owner, operator | US-05 |
| `POST /devices/{id}/stop` | Owner, operator | US-05 |
| `PATCH /devices/{id}/zones` | Owner, operator | US-11 |
| `GET /commands/{id}` | Member | US-05 |
| `PUT /devices/{id}/schedules/{slot}` | Owner, operator | US-09 |
| `GET /stream` | Signed in | US-06 |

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
    devices ||--o{ commands : receives
    devices ||--o{ zone_runs : reports
```

| Table | Main columns |
| --- | --- |
| `users` | `name`, `email` (lower case, unique), `password_hash`, `status`, `email_verified_at`, `failed_login_count`, `locked_until`, `password_changed_at`, `sessions_revoked_at`, `last_login_at`, and the code columns in US-01 |
| `accounts` | `name`, `timezone` |
| `account_members` | `account_id`, `user_id`, `role` (`OWNER`, `OPERATOR`, `VIEWER`); unique per pair |
| `refresh_tokens` | `user_id`, `family_id`, `token_hash`, `expires_at`, `used_at`, `revoked_at` |
| `devices` | `account_id`, `mqtt_tenant_id`, `mqtt_device_id`, `name`, `master_delay_seconds`, `last_seen_at`, `time_zone` (POSIX, as reported), `online` (null if the firmware doesn't report it), `location_id` (null: from before locations), `clock_send_at`, `clock_attempts`; 🟣 `firmware`, `config_version` |
| `locations` | `account_id`, `name`, `address`, `time_zone` (a name such as `Europe/London`) |
| `zones` | `device_id`, `number` (1–8), `name`, `state`, `reported_at`, `is_master`, `max_seconds`, `ends_at`, `close_at` |
| `schedules` | `device_id`, `slot` (1–4), `name`, `is_active`, `start_minute`, `days` (bits, lowest is Sunday), `pause_seconds`, `steps` (JSON), `saved_at`, `waiting_since`, `send_at`, `attempts`; always four per device |
| `commands` | `device_id`, `user_id`, `kind`, `zone_number`, `seconds`, `status`, `reason`, `idempotency_key`, `expires_at`, `settled_at` |
| `zone_runs` | `device_id`, `zone_number`, `source` (`app`, `controller`), `user_id`, `started_at`, `ended_at`; at most one open per zone |

Devices keep the ids already flashed on them (`mqtt_tenant_id`, `mqtt_device_id`), separate from our UUIDs.

## Commands: concurrent and fast

```mermaid
stateDiagram-v2
    [*] --> pending: saved
    pending --> sent: broker has it
    pending --> failed: broker_unavailable
    sent --> done: device reported it
    sent --> failed: no_answer, or superseded by a stop
    done --> [*]
    failed --> [*]
```

🟣 With firmware contract v1, `acknowledged` comes between `sent` and `done`.

🟢 Today:

- **One MQTT connection**, opened at start and kept. The API starts without a broker and connects when there is one.
- **One ordered queue per device**, with a goroutine only while it has work. "On" then "off" stays in order for one device, while
  different devices run in parallel. A slow device never holds up another.
- **At most 16 commands wait per device**; more get `429`. A start that waited 5 seconds isn't sent any more.
- **HTTP doesn't wait for the device.** It answers `202` once the broker has the message.
- **The closing time is saved before "on" is sent.** Every second the API looks for zones whose `close_at` has passed and sends "off",
  again every 30 seconds until the device confirms, for up to 3 hours. So a restart, a broker outage or a lost message only delays the
  closing. If a schedule on the device has reopened the same zone by then, its step is cut short.
- **Changes to one device wait for each other** through a lock on its row, so an event and a command can't overwrite one another.
- **Nothing sent before a connection broke arrives after it:** the API keeps no MQTT session.
- **Incoming messages** use a shared subscription, so each is handled by one replica. That needs MQTT 5 on the API's connection;
  devices stay on 3.1.1. The events of one device are handled in order.
- **Repeats are safe:** a client may send an `Idempotency-Key` header, and the same key returns the same command.

## Schedules

The database holds what the user wants, the controller runs what it has. The same loop that closes zones sends a schedule when its
`send_at` has passed:

- Saving sets `send_at` to now and clears `saved_at`.
- A report from the device with exactly this content sets `saved_at`. The days count only with a start time.
- Without that, it is sent every 30 seconds, 5 times. Then every 15 minutes if the device has ever reported, otherwise never: older
  firmware can't confirm, and writes its flash each time.
- A device reports all four slots when it connects. What differs is sent at once, so the user's version always wins.
- Nothing is sent just because the rows exist. The first report makes the API send every slot that isn't confirmed yet, which clears old
  schedules.

The location's time zone is sent in the same way, on `timezone/set`, whenever the device reports another one or the location changes.

The next runs are computed here, from the time zone the device reports, and only once all four slots are confirmed.

🟣 Before a second replica sends commands: a short Redis lock per device around save and publish, so two replicas can't swap two
commands, and `seq` from firmware contract v1, so an older report can't overwrite a newer one.

| Target | Value | Measured on 29 Dec 2026, everything on one laptop |
| --- | --- | --- |
| Request received → broker has the command | p95 under 300 ms | 191 ms, with 50 simulated devices at once |
| Device state received → on the user's screen | p95 under 500 ms | 208 ms until the app has it, with 50 simulated devices at once |
| Commands in parallel, different devices | 200 per second on one replica | About 450 per second |

## Live updates 🟢

`GET /api/v1/stream` is a Server-Sent Events stream for the caller's account ([US-06](../user-stories/US-06-live-updates.md)).

| Event | Data |
| --- | --- |
| `snapshot` | All devices with their zones: first on every connection, and again after Redis was away |
| `device` | One device's whole state, whenever it or a zone changed |
| `command` | A command's whole state |
| `ping` | Every 25 s, so clients and proxies know it is alive |

- **Changes are announced after they are saved**, from the watering use case. The message in the Redis channel `aqua:changes` holds only
  ids. Every replica gets it and wakes the account's streams.
- **Each stream reads the current state itself**, with the account's filter. A slow stream gets several changes as one, holds nobody up
  and never shows an older state after a newer one.
- **Without Redis**, the replica that handled a change still tells its own streams.
- **A stream ends** after 10 minutes, so the client returns with a fresh token; with its session, checked at every ping; when the user
  opens an eleventh; and at once when the API stops.

## Quality bar

- Use cases have unit tests with an injected clock. Storage tests run on a real PostgreSQL.
- `gofmt -l .`, `go vet ./...` and `go test -race ./...` are clean before a commit.
- Logs are structured and carry the correlation id. They never hold passwords, codes, tokens or email addresses.
- Nothing of our own hosting is fixed in the code: addresses, providers and limits are settings.
- `/health` says the process is alive; `/ready` 🟢 answers 503 when PostgreSQL or Redis is down, and also reports the connection to the broker.
