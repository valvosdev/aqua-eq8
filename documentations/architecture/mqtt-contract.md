# MQTT contract

Legend: 🟢 exists today · 🟣 new, to be built

"Today" was read from `firmware/components/device_mqtt/device_mqtt.c`, `device_schedule.c`, `zone_controller.c` and
`firmware/main/firmware.c` on 29 Dec 2026. If code and this page differ, the code is right: fix this page.

Every topic starts with `tenant/{tenant_id}/device/{device_id}/`. Both ids are strings of up to 63 characters stored on the device.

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
| Last will | None |

## Today: to the device 🟢

| Topic | Payload | Effect |
| --- | --- | --- |
| `zone/{1-8}/set` | `1` or `ON` → on; other text → off | Opens or closes the zone. **An empty payload also means on** ([FW-03](../findings/firmware-2026-12.md)) |
| `master/set` | `0` to `8` | Sets the master zone; `0` means none. Saved to flash |
| `schedule/{0-3}/set` | JSON, below | Saves a schedule slot |
| `schedule/{0-3}/start` | Ignored | Starts that slot; refused if one is running |

There is **no stop for schedules**: `schedule/{n}/stop` is received and ignored ([FW-02](../findings/firmware-2026-12.md)).

Schedule payload. Every field is optional, and a missing field keeps its value:

```json
{
  "name": "Morning",
  "is_active": true,
  "has_time": true,
  "hour": 6,
  "minute": 30,
  "interval": 20,
  "steps": [{ "zone": 1, "time": 420 }, { "zone": 2, "time": 600 }]
}
```

`interval` and `time` are in seconds. There are at most 8 steps, and names are cut to 31 characters. The firmware checks neither
zone numbers nor times, so the API must.

## Today: from the device 🟢

One topic, `state`, QoS 1, not retained:

```json
{ "event": "zone_on", "channel": 3 }
```

| `event` | When |
| --- | --- |
| `zone_on` | The valve opened: after the master delay, if there is a master |
| `zone_off` | A close was requested, even if the zone was already closed |
| `master_update` | The master changed; `channel` is the new one, or `0` |

## Behaviour the API must handle 🟢

- **No snapshot.** After a restart, the API can't ask which valves are open.
- **No online or offline message.** The API can't tell a quiet device from a dead one.
- **The master delay is silent.** With a master set, nothing arrives for 5 s after an "on".
- **Repeating "on" closes the valve.** With a master and a delay, "on" for an open zone closes it, waits, and reopens it. The API
  must not resend "on" to a zone that is already on.
- **The master zone sends no events** when switched directly.
- **There is no maximum run time.** A zone opened by hand or by MQTT stays open until told to close.
- **The master delay doesn't persist.** Every master change, including the one applied at boot, saves 5 s again.
- **Time zones** are POSIX strings such as `GMT0BST,M3.5.0/1,M10.5.0`, read at boot. The API stores IANA names such as
  `Europe/London` and must convert.

## v1 additions

All 🟣. They add to the topics above, so a device on today's firmware keeps working.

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
| `status` | Yes | `{"online":true,"firmware":"1.1.0"}`; the last will publishes `{"online":false}` |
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
