# US-09: Schedules on the controller

> **Plane:** VLS-19 · priority: high · labels: feature, area/api, area/firmware

**As an** owner of a controller, **I want** the schedules I save to reach the controller and stay there, **so that** it waters on the
right days even when the internet is down.

## Scope

In:

- The API stores four schedules for each controller, and keeps the controller equal to them.
- The firmware learns weekdays, refuses impossible values, and reports what it has.
- The API says when the next schedule starts.

Out:

- Screens: [US-10](US-10-schedule-screens.md).
- Starting a schedule from the app, skipping one run, and weather.
- Changing the time zone: see [US-14](US-14-locations.md).

## Acceptance criteria

1. **Saved.** Given the controller is online, when I save a schedule, then the controller has it within 5 seconds and the schedule's
   status goes from `waiting` to `saved`.
2. **Controller off.** Given the controller is off, when I save a schedule, then it stays `waiting`, and the controller gets it once
   it connects.
3. **No answer.** Then the API sends it every 30 seconds, 5 times, and after that every 15 minutes to a controller that has ever
   reported a schedule. To one with older firmware it sends nothing more.
4. **Weekdays.** Given a schedule for Monday and Friday at 06:30, then it starts on those days only, by the controller's clock.
5. **Without internet.** Given the controller loses the internet, then its schedules still start. After a power cut they start again
   once it has fetched the time.
6. **The app decides.** Given the controller reports something else than what I saved, then the API sends mine again.
7. **Starts empty.** Given a controller with older schedules gets the new firmware, when it first connects, then all four slots
   become what the app shows: empty, unless something was saved there. **The old schedules are lost.**
8. **Impossible values.** Given a zone over its maximum time, the master zone, more than 8 steps or no weekday with a start time, then
   the API answers `invalid_schedule` with the field, and nothing is sent.
9. **Next run.** Given the controller has confirmed all four schedules, then the API says which one starts next and when. Otherwise it
   leaves that out.
10. **Not allowed.** A viewer can't save a schedule, and somebody else's controller is not found.

## API

`PUT /devices/{id}/schedules/{slot}`, slot 1 to 4, replaces the whole schedule:

```json
{ "name": "Lawn", "is_active": true, "start_time": "06:30", "days": [1, 5], "pause_seconds": 20,
  "steps": [{ "zone_number": 3, "seconds": 600 }] }
```

- `days`: 1 is Monday, 7 is Sunday. At least one with a start time.
- `start_time`: in the controller's time zone. `null`: it only runs when started at the controller.
- `name`: needed with steps, at most 31 bytes. `steps`: at most 8, in order; an empty list clears the slot.
- `pause_seconds`: 0 to 3600, between two steps.

It answers `200` with the schedule, which also has `slot` and `status` (`waiting` or `saved`). A device, in `GET /devices`,
`GET /devices/{id}` and on the stream, also has:

```json
"schedules": [{ "slot": 1, "status": "saved", "…": "…" }],
"next_run": { "slot": 1, "name": "Lawn", "starts_at": "2027-04-05T05:30:00Z" }
```

`next_run` is `null` if nothing will start, and missing if that isn't known. [US-13](US-13-main-menu.md) replaced it with `next_runs`.

| Code | Status | When |
| --- | --- | --- |
| `invalid_schedule` | 400 | `field` names the first wrong one |
| `not_allowed` | 403 | Viewer |
| `device_not_found`, `schedule_not_found` | 404 | Unknown or not yours; slot not 1 to 4 |

## Data

- `schedules`: four rows for each device, see [Backend](../architecture/backend.md#database).
- `devices.time_zone`: what the controller reports, as a POSIX string.

## What stops the water

The controller times each step itself and closes any zone after 2 hours. "Stop all" in the app also ends a running schedule.

## Known limits

- A schedule that is due while another one runs is skipped. Of two at the same minute, only the lowest slot runs.
- The status button on the controller starts slot 1. With that slot empty it waters nothing.
- With firmware from before [US-14](US-14-locations.md), a schedule in the hour that repeats when summer time ends runs twice, and one in the
  hour that is skipped in spring doesn't run.

## Tasks

Firmware

- [x] Weekdays, without losing stored schedules
- [x] Refuse values out of range; report on connecting and after every change
- [x] Try it in the emulator
- [ ] Try it on a real controller, with no valves connected

API

- [x] Migration, validation, sending and comparing, next run; tests
- [x] Endpoint; the simulated device stores, reports and runs schedules; tests

## Depends on

- US-05 and US-06
- FW-02 and FW-03: the same firmware update brings all of it
