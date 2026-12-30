# US-14: Locations

> **Plane:** VLS-24 · priority: high · labels: feature, area/api, area/mobile, area/web, area/firmware

**As a** garden owner, **I want** to say where my controller is, **so that** a schedule for 01:00 runs at 01:00 there, wherever I am.

## Scope

In:

- Locations with a name, an optional address and a time zone. An account can have many, and each controller is at one.
- Choosing the location, and with it the time zone, while adding a controller.
- Adding, changing and deleting locations, and moving the controller to another one, on the phone and on the web.
- Firmware: a new time zone over MQTT, and no missed or double run when the clocks change.

Out:

- Several controllers on Home and Schedule: [US-15](US-15-several-controllers.md).
- Coordinates, looking up an address, and weather. They come together, in a later story.

## Why schedules aren't stored in UTC

Things that happened, such as a watering or a command, are stored in UTC. A schedule is a rule for a clock on the wall: 01:00 in London is
01:00 UTC in winter and 00:00 UTC in summer. Stored in UTC, it would move by an hour twice a year. So a schedule keeps its wall time, and the
location's time zone says which wall. The controller turns this into moments itself, also without the internet.

A time zone is a name such as `Europe/London`, not an offset such as `+1`, because only the name knows when the clocks change.

## Acceptance criteria

1. **First controller.** Given I add a controller and have no location, then I name one ("Home" is suggested) and see my phone's time
   zone, which I can change, before the search starts.
2. **Another try.** Given setup stops after the location was made, when I try again on the same screen, then it isn't made twice.
3. **Runs by its location.** Given a location in New York, when a schedule says 01:00, then it runs at 01:00 in New York, also while my
   phone is in London.
4. **Which clock.** Then the Schedule page names the location and its time zone. Home does so when the phone's clock differs.
5. **Change.** Given I change a location's time zone, or move the controller to a location with another one, then the controller gets it
   within seconds if it is connected, otherwise when it connects. Schedules keep their times.
6. **Waiting.** Given the controller hasn't confirmed its time zone, then Garden says so, and that it still runs by its old clock.
7. **Delete.** Given no controller is at a location, when I delete it, then I am asked first, by its name. With a controller there it is
   refused, and I am told to move the controller first.
8. **Clocks go forward.** Given a schedule starts in the hour that is skipped, then it runs right after the change.
9. **Clocks go back.** Given a schedule starts in the hour that repeats, then it runs once.
10. **Controllers from before.** Given a controller has no location, then it keeps the time zone it has, and Garden offers "Set location".
11. **Not the owner.** Then members see locations but can't change them, and the API answers `not_allowed`.

## API

| Method and path | Body | Answer |
| --- | --- | --- |
| `GET /locations` | | `{"locations":[…]}` |
| `POST /locations`, `PUT /locations/{id}` | `{"name":"Home","address":"","time_zone":"Europe/London"}` | The location with its `id` |
| `DELETE /locations/{id}` | | `204` |
| `PUT /devices/{id}/location` | `{"location_id":"…"}` | `204` |
| `GET /time-zones` | | `{"time_zones":["Africa/Abidjan", …]}` |

`POST /devices` also needs `location_id`. `POST /devices/{id}/setup` has no body any more.

A device has `location`, which is `null` if none is set, and `clock`: `saved`, or `waiting` until the controller reports the location's time
zone.

| Code | Status | When |
| --- | --- | --- |
| `invalid_location_name` | 400 | Empty, more than 40 characters, or control characters |
| `invalid_address` | 400 | More than 200 characters, or control characters |
| `invalid_time_zone` | 400 | Not in the list |
| `not_allowed` | 403 | Not the owner |
| `location_not_found` | 404 | Unknown or not yours |
| `location_in_use` | 409 | A controller is there |
| `location_missing` | 409 | Setup of a controller without a location |

To the device: [`timezone/set`](../architecture/mqtt-contract.md#today-to-the-device-).

## Screens

- Garden: the controller with its location, and the list of locations. One page for a location, one for moving the controller.
- Phone: setup begins with the names and the time zone. The time zone is a dropdown with a search.
- Web: the time zone is a menu grouped by region.

## Data

`locations` (`account_id`, `name`, `address`, `time_zone`). `devices` gets `location_id`, `clock_send_at` and `clock_attempts`.

## Security notes

- A location of another account answers `location_not_found`. The database also refuses a device and a location of different accounts.
- An address is personal. It is optional, isn't logged and isn't sent to any other service.

## What stops the water

Nothing here opens a valve. A new time zone doesn't end a run in progress, and the limit of 2 hours per zone stays.

## Tasks

API

- [x] Table, endpoints, sending the time zone until it is confirmed, simulated device; tests

Firmware

- [x] `timezone/set`, and the rule for nights when the clocks change; test on the computer
- [ ] Flash the real controller and check both

Shared client

- [x] Locations, time zone search, demo data, texts; tests

Mobile

- [x] Setup step, Garden, location, move; tests

Web

- [x] Garden, location, move; tests

## Depends on

- US-09, US-12, US-13
