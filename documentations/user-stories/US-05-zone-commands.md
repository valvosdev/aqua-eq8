# US-05: Start and stop zones through the API

> **Plane:** VLS-15 · priority: high · labels: feature, area/api

**As an** owner or operator of a controller, **I want** the API to start a zone for a set time and to stop it, **so that** the apps can
water for real, and the water stops even when something goes wrong.

## Scope

In:

- The API's connection to the MQTT broker.
- Starting a zone for a number of seconds, stopping a zone, stopping everything, and reading what the device reported.
- A command-line program that adds a device to an account, until devices can be claimed in the app.
- A simulated device, so nobody needs a real valve to develop or test.

Out:

- Any change to the firmware. This works with the topics it has [today](../architecture/mqtt-contract.md#today-to-the-device-).
- Whether a device is online. Today's firmware doesn't report it, so a command to a device that is off ends as "no answer".
- Live updates over SSE and the dashboard on real data: the next stories. Until then, an app asks again for the command and the device.
- Editing schedules, history, claiming a device in the app.
- More than one API replica sending commands: that needs a lock per device in Redis.

## Acceptance criteria

1. **Start.** Given zone 3 is off, when I start it for 600 seconds, then the API answers `202` with a command as soon as the broker has
   the message, and the command is `done` once the device reports the zone on.
2. **It ends by itself.** Given zone 3 was started for 600 seconds, when 600 seconds have passed since the device reported it on, then
   the API sends "off" within 2 seconds.
3. **"Off" is repeated.** Given the device doesn't confirm that "off", then the API sends it again every 30 seconds, for up to 3 hours,
   until it does. Restarting the API doesn't lose this.
4. **Stop.** Given a zone is on or waiting for the master valve, when I stop it, then the command is `done` once the device reports it
   off. A start that was still waiting becomes `failed` with the reason `superseded`.
5. **Stop everything.** When I stop the device, then a running schedule ends and every zone closes. It is `done` when no zone is on and
   the zones have reported it.
6. **No answer.** Given the device doesn't report within 5 seconds, plus the master delay for a start, then the command is `failed` with
   the reason `no_answer`. After a failed start the API also sends "off", because the valve may have opened.
7. **Only what the device said.** Then a zone's state changes only when the device reports it, never because a command was sent.
8. **Already on.** Given a zone is on, when I start it again, then I get `409 zone_already_on` and nothing is sent: today's firmware
   would close and reopen the valve. While a start waits for its answer, another one gets `409 zone_starting`.
9. **Master valve.** Given zone 1 is the master, when I start it, then I get `409 zone_is_master`.
10. **Duration.** Given a zone allows at most 3600 seconds, when I ask for 0, 3601 or no seconds, then I get `400 invalid_duration`.
11. **Same request twice.** Given I repeat a request with the same `Idempotency-Key`, then I get the first command back and nothing is
    sent again.
12. **Broker unreachable.** Then the answer is `503 broker_unavailable`, and `/ready` shows the broker as down. The API starts without
    the broker and connects when it is there.
13. **Not mine.** Given a device of another account, then every endpoint answers `404`. Given I am only a viewer, then I can read, and
    commands answer `403 not_allowed`.
14. **Order and speed.** Then commands for one device are sent in the order they arrived, and a slow device doesn't delay another. From
    request to broker takes under 300 ms for 95 of 100 commands, with 50 devices at once.

## API

| Method and path | Body | Answer |
| --- | --- | --- |
| `GET /devices` | | `{"devices":[…]}` |
| `GET /devices/{id}` | | A device |
| `POST /devices/{id}/zones/{n}/commands` | `{"action":"on","seconds":600}` or `{"action":"off"}` | `202` and a command |
| `POST /devices/{id}/stop` | | `202` and a command |
| `GET /commands/{id}` | | A command |

```json
{
  "id": "…", "name": "Garden", "last_seen_at": "2027-04-02T06:31:10Z",
  "zones": [{ "number": 3, "name": "Zone 3", "state": "on", "is_master": false, "ends_at": "2027-04-02T06:41:10Z", "max_seconds": 3600 }]
}
```

```json
{
  "id": "…", "device_id": "…", "kind": "on", "zone_number": 3, "seconds": 600,
  "status": "sent", "reason": null, "created_at": "2027-04-02T06:31:05Z", "settled_at": null
}
```

`kind` is `on`, `off` or `stop`. `status` is `pending`, `sent`, `done` or `failed`. `reason` is `no_answer`, `superseded` or
`broker_unavailable`. `ends_at` is empty for a zone opened by a button or a schedule.

| Code | Status |
| --- | --- |
| `device_not_found`, `zone_not_found`, `command_not_found` | 404 |
| `invalid_action`, `invalid_duration`, `invalid_idempotency_key` | 400 |
| `not_allowed` | 403 |
| `zone_already_on`, `zone_starting`, `zone_is_master`, `idempotency_key_reused` | 409 |
| `device_busy`: more than 16 commands wait for this device, or a start waited longer than 5 seconds | 429 |
| `broker_unavailable` | 503 |

## Data

- `devices`: `account_id`, `mqtt_tenant_id`, `mqtt_device_id` (unique together), `name`, `master_delay_seconds`, `last_seen_at`
- `zones`: `device_id`, `number`, `name`, `state` (`off`, `on`), `is_master`, `max_seconds`, `reported_at`, `ends_at`, `close_at`
- `commands`: `device_id`, `user_id`, `kind`, `zone_number`, `seconds`, `status`, `reason`, `idempotency_key`, `expires_at`, `settled_at`

`close_at` is when the API next sends "off". It is saved before "on" is sent.

## What stops the water

| What goes wrong | What closes the valve |
| --- | --- |
| The app is closed or loses its connection | The API, at `close_at` |
| The API restarts | The API, at `close_at`, which is in the database |
| "Off" gets lost | The API repeats it |
| "On" arrives, but its confirmation is lost | The API sends "off" after the timeout |
| The API or the broker stays down, or the device loses Wi-Fi | The device, after 2 hours ([FW-03](../findings/firmware-2026-12.md)). The buttons on it always work |

**A device flashed before FW-03 has no 2-hour limit.** Don't connect it to real valves through the API before it is flashed.

## Security notes

- Every query filters by account.
- Commands are never retained, and the broker doesn't keep them for a later connection.
- The API checks the broker's certificate and has its own client certificate. Today that is the certificate every device has;
  separate ones come with [device identity](../architecture/security.md#device-identity).
- Tenant and device ids become part of a topic, so `/`, `+` and `#` are refused.

## Tasks

API

- [x] Tables, domain types and storage
- [x] MQTT gateway: connection, topics, events
- [x] Commands: rules, one queue per device, confirmation, timeouts, closing on time
- [x] Endpoints and error codes
- [x] `/ready` reports the real connection
- [x] `cmd/device` to add a device; `cmd/simulator` for a simulated one
- [x] Tests, including one through a real broker
- [x] Try it against the real firmware in the emulator
- [x] Measure criterion 14: 95 of 100 within 191 ms on 29 Dec 2026, everything on one laptop

With the real device, coils unplugged

- [ ] Sign the real broker's certificate again with its host name as `subjectAltName`, using the same authority. Today it has none, and
  the API refuses such a certificate. Devices don't check the name, so they need no new firmware for this
- [ ] Start and stop a zone, let one end by itself, and stop everything during a schedule

## Depends on

- US-02 for sign-in
- FW-02 and FW-03 flashed, and the broker's certificate with a name, before it is used on a real device
