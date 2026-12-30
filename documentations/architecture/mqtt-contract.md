# MQTT contract

Legend: 🟢 exists today · 🟣 new, to be built

"Today" was read from `firmware/components/device_mqtt/device_mqtt.c`, `device_schedule.c`, `zone_controller.c` and
`firmware/main/firmware.c` on 29 Dec 2026. If code and this page differ, the code is right: fix this page.

**A device flashed before the fixes of FW-02 and FW-03 behaves differently:** an empty payload opens the zone, there is no schedule
stop and no maximum run time. Before [US-09](../user-stories/US-09-schedule-sync.md) there were no weekdays, no checks of schedule
values and no schedule reports. See the [findings](../findings/firmware-2026-12.md).

Every topic starts with `tenant/{tenant_id}/device/{device_id}/`. Both ids are strings of up to 63 characters stored on the device. They
are given to it [during setup](../user-stories/US-12-add-controller.md#what-the-firmware-expects), with the broker's address.

## Connection 🟢

| Setting | Value |
| --- | --- |
| Protocol | MQTT 3.1.1 over TLS, client certificate required |
| Client id | `esp32-device-{device_id}` |
| Keepalive | 15 s |
| Session | Clean: messages sent while it is offline are lost, which is what we want for valves |
| Reconnect | 10 s |
| Starts | Only after the first clock sync (SNTP) |
| Server name check | Switched off in the firmware |
| Last will | `{"online":false}` to `status`, retained. Firmware before December 2026 has none |

## Today: to the device 🟢

| Topic | Payload | Effect |
| --- | --- | --- |
| `zone/{1-8}/set` | `1` or `ON` → on; `0` or `OFF` → off | Opens or closes the zone. Anything else, also an empty payload, is ignored |
| `master/set` | `0` to `8` | Sets the master zone; `0` means none. Saved to flash. Anything else is ignored |
| `timezone/set` | POSIX time zone, such as `GMT0BST,M3.5.0/1,M10.5.0` | Used at once and saved to flash. The answer is the `schedule` report of slot 0, with the new `tz`. Firmware before December 2026 ignores it |
| `schedule/{0-3}/set` | JSON, below | Saves a schedule slot |
| `schedule/{0-3}/start` | Ignored | Starts that slot; refused if one is running |
| `schedule/{0-3}/stop` | Ignored | Closes **every** zone and ends the schedule, if that slot is the one running |

Schedule payload. Every field is optional, and a missing field keeps its value:

```json
{
  "name": "Morning",
  "is_active": true,
  "has_time": true,
  "hour": 6,
  "minute": 30,
  "days": 34,
  "interval": 20,
  "steps": [{ "zone": 1, "time": 420 }, { "zone": 2, "time": 600 }]
}
```

`days` has one bit per weekday, the lowest for Sunday: 34 is Monday and Friday, 127 is every day. `interval` and `time` are in seconds.

A message with a value out of range changes nothing: `days` 1–127, `hour` 0–23, `minute` 0–59, `interval` 0–3600, at most 8 steps,
`zone` 1–8, `time` 1–7200. Names are cut to 31 bytes. Flash is written only when something changed. The whole message must fit in 1024
bytes; a longer one is ignored.

## Today: from the device 🟢

Everything is sent with QoS 1 and not retained. `state` carries events:

```json
{ "event": "zone_on", "channel": 3 }
```

| `event` | When |
| --- | --- |
| `zone_on` | The valve opened: after the master delay, if there is a master |
| `zone_off` | A close was requested, even if the zone was already closed |
| `master_update` | The master changed; `channel` is the new one, or `0` |

`state/schedule/{0-3}` carries what a slot holds. It has all fields of the schedule payload, plus:

| Field | Meaning |
| --- | --- |
| `why` | `connect`: sent for all four slots on every connection. `set`: the answer to `schedule/{n}/set`, also when that was refused |
| `tz` | The time zone the device uses, as a POSIX string. Empty means UTC |

### `status`

Retained. `{"online":true}` on every connection. The broker publishes the last will, `{"online":false}`, when the device is gone without
a word, about 25 s after it lost its power or Wi-Fi. The API subscribes to it without `$share`, because the broker repeats retained
messages only to ordinary subscriptions.

## Behaviour the API must handle 🟢

- **No snapshot.** After a restart, the API can't ask which valves are open.
- **Older firmware sends no `status`.** Then the API can't tell a quiet device from a dead one, and `online` is `null`.
- **`status` can be old after the broker itself was down**, until the device connects again.
- **The master delay is silent.** With a master set, nothing arrives for 5 s after an "on".
- **Repeating "on" closes the valve.** With a master and a delay, "on" for an open zone closes it, waits, and reopens it. The API
  must not resend "on" to a zone that is already on.
- **The master zone sends no events** when switched directly.
- **A zone closes by itself after 2 hours**, with a normal `zone_off`. Another "on" starts the 2 hours again.
- **Events can be missing.** More than 32 waiting at once are dropped.
- **The master delay doesn't persist.** Every master change, including the one applied at boot, saves 5 s again.
- **A schedule can be skipped.** One that is due while another runs is skipped, and of two at the same minute only the
  lowest slot runs.
- **When the clocks change**, a start in the skipped hour runs right after the change, and one in the repeated hour runs only the first time.
  Firmware before December 2026 skips the first and runs the second twice.
- **The status button starts slot 0.**
- **Time zones** are POSIX strings such as `GMT0BST,M3.5.0/1,M10.5.0`, read at boot, after setup and on `timezone/set`. The API computes the
  next runs from the string the device reports. It converts the location's zone, such as `Europe/London`, with
  `api/internal/domain/device/timezones.txt`. Countries change their rules: run `go generate` there now and then.

## v1 additions

All 🟣, except `status` without `firmware`, which is [there](#status). They add to the topics above, so a device on today's firmware keeps working.

### To the device

| Topic | Payload |
| --- | --- |
| `zone/{1-8}/command` | `{"id":"<uuid>","action":"on","max_seconds":600}` or `{"id":"<uuid>","action":"off"}` |
| `stop` | `{"id":"<uuid>"}`: stop the running schedule and close every zone |
| `schedule/{0-3}/stop` | `{"id":"<uuid>"}` |
| `config/set` | `{"id":"<uuid>","version":7,"master":1,"master_delay":5,"timezone":"GMT0BST,…"}` |
| `snapshot/get` | `{"id":"<uuid>"}` |

`max_seconds` is required. The device also applies its own upper limit, so a lost "off" can't flood a garden.

### From the device

| Topic | Retained | Payload |
| --- | --- | --- |
| `status` | Yes | `{"online":true,"firmware":"1.1.0"}`: adds the version |
| `snapshot` | Yes | Whole state, below: on connect, on change and on request |
| `ack` | No | `{"id":"<uuid>","result":"accepted"}` or `{"id":"<uuid>","result":"rejected","reason":"busy"}` |
| `telemetry` | No | `{"uptime":86400,"wifi_rssi":-62,"free_heap":124832}` every 60 s |

```json
{
  "seq": 1042,
  "at": "2027-04-02T06:31:10Z",
  "master": 1,
  "master_delay": 5,
  "config_version": 7,
  "zones": [{ "n": 3, "state": "on", "source": "app", "ends_at": "2027-04-02T06:41:10Z" }],
  "running_schedule": null
}
```

Zone `state` is `off`, `waiting` or `on`. `source` is `button`, `app` or `schedule`. `seq` only goes up until a reboot, so the API
can drop old messages. Zones not listed are off.

### Rules

- Commands use QoS 1 and are **never retained**.
- The device remembers its last 16 command ids and ignores repeats, because QoS 1 can deliver twice.
- Unknown JSON fields are ignored on both sides.
- An empty or unreadable payload does nothing.
