# Aqua:eq8 API

Design: [backend architecture](../documentations/architecture/backend.md).

## Start

You need Go 1.26 and Docker.

```bash
cd api
make up        # PostgreSQL, Redis, MQTT broker, mail catcher
make migrate   # create or update the database
make run       # http://localhost:4020
```

`make run` creates `.env` from `.env.example` the first time. Every setting is explained there.

| Address | What |
| --- | --- |
| `localhost:4020/health` | The process is alive |
| `localhost:4020/ready` | PostgreSQL and Redis work. A missing broker connection is shown, but doesn't count |
| `localhost:8025` | Every email the API sent |

Port already in use? Set `AQUA_LOCAL_POSTGRES_PORT`, `AQUA_LOCAL_REDIS_PORT`, `AQUA_LOCAL_MQTT_PORT`, `AQUA_LOCAL_SMTP_PORT` or
`AQUA_LOCAL_MAIL_PORT` before `make up`, and the matching setting in `.env`.

`make down` stops the services and keeps the data. To delete the local data as well:
`docker compose -f ../deployment/compose/compose.yaml down --volumes`.

## Test

```bash
make test      # needs `make up`
make check     # format, vet and tests: run before every commit
```

Database tests create their own database and drop it afterwards; `pgtest.New(t)` gives you one. Without `AQUA_TEST_DATABASE_URL` they are
skipped, except in CI, where that is a failure.

## Change the database

Add a numbered file to [`migrations/sql`](migrations/sql/README.md) and run `make migrate`.

## Water without water

A simulated controller answers like the firmware does. Sign up in the app or with the API first.

```bash
make device ARGS="-email you@example.com -tenant local -device 1 -name Garden -master 1"   # once
make simulator ARGS="-tenant local -device 1 -master 1"
```

Then start and stop zones as in [US-05](../documentations/user-stories/US-05-zone-commands.md). **`make device` works for a real
controller too, and starting its zone opens a real valve.** Read "What stops the water" in that story first.

## Local broker

It accepts only clients with a certificate. `make up` creates test certificates in `deployment/compose/certs/`, which git ignores:

```bash
cd ../deployment/compose
mosquitto_sub -h localhost -p 8883 -t '#' -v --cafile certs/ca.crt --cert certs/client.crt --key certs/client.key
```
