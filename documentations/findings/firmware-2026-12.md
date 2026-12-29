# Firmware findings, December 2026

Found on 29 Dec 2026 by reading the firmware while writing the [MQTT contract](../architecture/mqtt-contract.md). No firmware was
changed and no command was sent to a device. The next watering season is the deadline for all four.

| | Finding | Evidence | Priority |
| --- | --- | --- | --- |
| FW-01 | The device restarts about every hour | Code, and the broker log | Urgent |
| FW-02 | A running schedule can't be stopped over MQTT | Code | High |
| FW-03 | An empty zone message opens the valve | Code | Urgent |
| FW-04 | Certificates expire on 26 June 2027 | The certificates | High |

## FW-01: Device restarts about every hour

> **Plane:** VLS-5 · priority: urgent · labels: finding, area/firmware

The device appears to crash and restart each time it syncs its clock, which is once an hour. A restart closes every valve and ends a
running schedule, so watering is cut short.

**Cause.** `on_time_synchronized` in `firmware/main/firmware.c` (line 78) runs on every sync, not only the first. It calls
`device_mqtt_start`, which returns `ESP_ERR_INVALID_STATE` when MQTT is already running. `ESP_ERROR_CHECK` turns that into an abort.
The sync interval is 3,600,000 ms (`CONFIG_LWIP_SNTP_UPDATE_DELAY`).

**Evidence.** The broker's log shows a device connecting again every 3,608 or 3,609 seconds. At each reconnect the previous connection was still open, so the device had vanished without closing it.

**Confirm on a device.** Leave it on a serial monitor for just over an hour, with no valves wired. Look for `ESP_ERROR_CHECK failed`
right after "Time synchronization validated".

**Fix.**

- [ ] Start MQTT only on the first sync; later syncs do nothing
- [ ] Log the error instead of aborting when MQTT can't start
- [ ] Check the Wi-Fi reconnect path, which calls `esp_sntp_init` again
- [ ] Run a device for 3 hours with a schedule running across a sync

## FW-02: Schedule stop command is ignored

> **Plane:** VLS-6 · priority: high · labels: finding, area/firmware

`deployment/stop_schedule.sh` publishes to `schedule/{n}/stop`, but `device_mqtt.c` (lines 121–130) handles only `/set` and `/start`.
The message is received and dropped, with no error. The only ways to stop a schedule are the status button on the device or switching
off its power. Closing the current zone doesn't help: the next step opens its own.

**Also:** the start and stop scripts accept schedules 1 to 4, while the firmware numbers them 0 to 3. So `start_schedule.sh <device> 1`
starts the **second** slot, 4 is refused by the device, and slot 0 can't be reached.

**Confirm on a device.** Start a schedule with no valves wired, run the stop script, and see the next zone still come on.

**Fix.**

- [ ] Handle `/stop` by calling the existing `device_schedule_stop_current`, only when that slot is the one running
- [ ] Check that function deletes its task safely; it can be stopped while holding a lock
- [ ] Make the scripts and the firmware use the same numbers, 0 to 3

## FW-03: Empty zone message opens the valve

> **Plane:** VLS-7 · priority: urgent · labels: finding, area/firmware

`device_mqtt.c` line 72 decides "on" with `strncmp(payload, "1", payload_len) == 0`. With an empty payload the length is 0, and
comparing zero characters always matches. An empty message on `zone/{n}/set` therefore **opens** the valve. So does the single letter
`O`.

Empty messages are easy to send by accident: publishing one is the standard way to clear a retained message. There is also no maximum
run time, so the valve would stay open until someone closes it.

**Confirm on a device.** With no valves wired, publish an empty message to a zone and watch its light.

**Fix.**

- [ ] Compare the length as well as the text; accept only `1`, `ON`, `0` and `OFF`
- [ ] Ignore and log anything else
- [ ] Add a maximum run time per zone in the firmware, so no message can leave a valve open for good

## FW-04: MQTT certificates expire on 26 June 2027

> **Plane:** VLS-8 · priority: high · labels: finding, area/firmware, area/infra

The certificate authority, server and client certificates were created on 26 June 2026 for 365 days. When they expire, the device and
the broker stop trusting each other, and remote control ends in the middle of the season. Schedules on the device and its buttons keep
working.

The certificates are **built into the firmware**, and there are no over-the-air updates yet. Every device must be reflashed by cable
before that date.

**Confirm.** `openssl x509 -in deployment/certs/client.crt -noout -enddate`, and the same for the other two.

**Fix.**

- [ ] Decide whether to only renew, or to move at the same time to one certificate per device, delivered during BLE setup instead of
  built in (see `architecture/security.md`). Paid hosting needs that anyway, and it would save a second round of reflashing
- [ ] Create a new authority with a long life, such as 10 years, and keep its key off the cluster and out of the firmware
- [ ] Update `generate-cert-key.sh`: longer life, and the broker's name in the server certificate
- [ ] Have the broker trust both the old and the new authority while devices are being reflashed
- [ ] Reflash every device and check that each connects, before May 2027
- [ ] Add a reminder or alert 60 days before the next expiry
