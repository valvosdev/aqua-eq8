# Firmware findings, December 2026

Found on 29 Dec 2026 by reading the firmware while writing the [MQTT contract](../architecture/mqtt-contract.md). No command was sent
to a device. The next watering season is the deadline for all four.

| | Finding | Evidence | Priority |
| --- | --- | --- | --- |
| FW-01 | The device restarts about every hour, and after Wi-Fi dropouts. Fixed in code, not yet on the device | Code, the broker log, an emulator | Urgent |
| FW-02 | A running schedule can't be stopped over MQTT. Fixed in code, not yet on the device | Code, an emulator | High |
| FW-03 | An empty zone message opens the valve, and the device can freeze. Fixed in code, not yet on the device | Code, an emulator | Urgent |
| FW-04 | Certificates expire on 26 June 2027 | The certificates | High |

## FW-01: Device restarts about every hour

> **Plane:** VLS-5 · priority: urgent · labels: finding, area/firmware

The device appears to crash and restart each time it syncs its clock, which is once an hour. A restart closes every valve and ends a
running schedule, so watering is cut short.

**Cause.** `on_time_synchronized` in `firmware/main/firmware.c` ran on every sync, not only the first. It called
`device_mqtt_start`, which returns `ESP_ERR_INVALID_STATE` when MQTT is already running. `ESP_ERROR_CHECK` turned that into an abort.
The sync interval is 3,600,000 ms (`CONFIG_LWIP_SNTP_UPDATE_DELAY`).

Two more ways to the same restart, found while fixing it:

- **Every Wi-Fi reconnect.** Getting an address set the clock sync's mode again, and ESP-IDF aborts when that happens while the sync
  is running.
- **MQTT that can't start**, for example without a broker address: a restart at every sync, over and over.

**Evidence.** The broker's log shows a device connecting again every 3,608 or 3,609 seconds. At each reconnect the previous connection was still open, so the device had vanished without closing it.

**Reproduced** on 29 Dec 2026 in Espressif's emulator, running the real `app_main` with Ethernet in place of Wi-Fi and a clock sync
every 15 seconds. The old firmware restarted in all three cases. The fixed one didn't, and a schedule ran for its full time across
three syncs and a reconnect.

**Confirm on a device.** With no valves wired, start a schedule longer than an hour and leave the device on a serial monitor for 3
hours. "Clock synchronized." must appear about once an hour, with no restart. Then switch the Wi-Fi off for a minute: the device must
reconnect without restarting.

**Fix.**

- [x] Start MQTT only on the first sync; later syncs do nothing, unless it failed to start
- [x] Log the error instead of aborting when MQTT can't start
- [x] Check the Wi-Fi reconnect path, which calls `esp_sntp_init` again
- [ ] Run a device for 3 hours with a schedule running across a sync

## FW-02: Schedule stop command is ignored

> **Plane:** VLS-6 · priority: high · labels: finding, area/firmware

`deployment/stop_schedule.sh` publishes to `schedule/{n}/stop`, but `device_mqtt.c` handled only `/set` and `/start`. The message was
received and dropped, with no error. The only ways to stop a schedule were the status button on the device or switching off its power.
Closing the current zone didn't help: the next step opened its own.

**Also:**

- The start and stop scripts accepted schedules 1 to 4, while the firmware numbers them 0 to 3. So 1 started the **second** slot, 4
  was refused by the device, and slot 0 couldn't be reached.
- The status button stopped a schedule by deleting its task. A task deleted while it holds the zone lock never gives it back, and then
  no valve can be closed any more.

**Now.** A stop closes **every** zone, also those opened by hand. It is ignored if that slot isn't the one running. The scripts accept
0 to 3; the numbers 1 to 3 mean the same slots as before.

**Tested** on 29 Dec 2026 in the emulator: stopping the running schedule, stopping another one, a second start while one runs, start
and stop right after each other, and starting again afterwards.

**Confirm on a device.** Start a schedule with no valves wired and run the stop script: all zone lights go out and the next zone doesn't
come on. Then do the same with the status button.

**Fix.**

- [x] Handle `/stop`, only when that slot is the one running
- [x] Let the schedule's task end by itself instead of deleting it
- [x] Make the scripts and the firmware use the same numbers, 0 to 3
- [ ] Check it on a device

## FW-03: Empty zone message opens the valve

> **Plane:** VLS-7 · priority: urgent · labels: finding, area/firmware

`device_mqtt.c` decided "on" with `strncmp(payload, "1", payload_len) == 0`. With an empty payload the length is 0, and comparing zero
characters always matches. An empty message on `zone/{n}/set` therefore **opened** the valve. So did the single letter `O`. An empty
message on `master/set` removed the master valve.

Empty messages are easy to send by accident: publishing one is the standard way to clear a retained message. There was also no maximum
run time, so the valve would stay open until someone closed it.

**The device could also freeze**, found while testing the fix. Handling an MQTT command and reporting that a zone opened each waited for
a lock the other one held. From then on zones, buttons and MQTT were dead, and an open valve stayed open until the power was
switched off. It takes a command arriving at the moment a zone opens after the master delay, so it is rare in daily use. Events now
wait in a queue of their own. If more than 32 are waiting, further ones are dropped and logged; the zones still switch.

**Now.** Only `1`, `ON`, `0` and `OFF` count; anything else is ignored and logged. Any zone, the master included, closes after 2 hours
(`ZONE_MAX_RUN_SEC`), and a schedule step can't run longer than that.

**Tested** on 29 Dec 2026 in the emulator, old and new firmware side by side:

- Empty and `O`: the old firmware opened the valve, the new one ignored them. An empty `master/set` is ignored too.
- Maximum run time: checked with a limit of 12 seconds, not with the full 2 hours.
- Freeze, by sending about 500 messages in a few seconds: the old firmware froze in 2 runs. The new one still answered in every run that
  counts, 6 in the last series. Runs in which the emulator's own clock stopped don't count; that happened with both versions.

**Confirm on a device.** With no valves wired, publish an empty message to a zone: its light stays off. Then leave one zone on for more
than 2 hours: it must close by itself.

**Fix.**

- [x] Compare the length as well as the text; accept only `1`, `ON`, `0` and `OFF`
- [x] Ignore and log anything else
- [x] Add a maximum run time in the firmware, so no message can leave a valve open for good
- [x] Report events without waiting for the MQTT client
- [ ] Check it on a device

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
- [ ] Update `generate-cert-key.sh`: longer life, and the broker's name in the server certificate as `subjectAltName`. The API can't
  connect without it (US-05), and this part works with the current authority, without reflashing
- [ ] Have the broker trust both the old and the new authority while devices are being reflashed
- [ ] Reflash every device and check that each connects, before May 2027
- [ ] Add a reminder or alert 60 days before the next expiry
