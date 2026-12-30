# US-13: Main menu and Home

> **Plane:** VLS-23 · priority: medium · labels: feature, area/api, area/mobile, area/web, area/firmware

**As a** signed-in user, **I want** a menu at the bottom of every page, **so that** each part of the app is one tap away.

## Scope

In:

- The menu: Home, Garden, Schedule, Profile.
- Home also shows the next runs and how much was watered on each of the last seven days.
- A bar at the top of every page: logo, the page's name, and how many controllers are online.
- Garden is the place for controllers. For now it has the account's one controller.

Out:

- Locations with a name and a time zone: [US-14](US-14-locations.md). More than one controller: [US-15](US-15-several-controllers.md).
- Settings for the user and the app. They come to Profile.

## Acceptance criteria

1. **Everywhere.** Given I am signed in, then the menu is at the bottom of every page, also while I change a schedule or set up a
   controller. Before signing in there is no menu.
2. **Where I am.** Then the part I am in is marked by colour and bold text, and screen readers say it.
3. **Coming back.** Given I left a page open in one part on the phone, when I return to that part, then the page is still there. A second
   tap goes to the part's first page.
4. **Coming up.** Given the controller has confirmed its schedules, then Home shows the next three runs with day, time and length, or
   "Nothing scheduled". Otherwise it shows nothing about them.
5. **Last seven days.** Then Home shows the minutes for each day, by the controller's clock, and the total.
6. **No controller.** Given my account has none, then Home and Garden offer the owner to add one on the phone, and point to the phone app on
   the web.
7. **Stop.** Given I am on Home, then "Stop all" stays in view above the menu.
8. **Bar at the top.** Given I am signed in, then every page shows its name and "x/y online" at the top, or "No controllers yet".
9. **Dot.** Then the dot is green if all controllers are online, yellow if one is offline, and red if an offline one has a coming run or a
   schedule that is switched on. Red also says "watering planned", so that colour isn't the only sign.
10. **Not known.** Given a controller's firmware doesn't report it, or the server can't be reached, then the bar says so and claims nothing.

## API

A device, in `GET /devices`, `GET /devices/{id}` and on the stream, has:

```json
"next_runs": [{ "slot": 1, "name": "Lawn", "starts_at": "2027-04-05T05:30:00Z", "utc_offset_seconds": 3600 }],
"water_days": [{ "date": "2027-04-02", "seconds": 1200 }],
"online": true
```

- `next_runs` replaces `next_run`: at most three, soonest first. It is empty if nothing will start, and missing if that isn't known.
- `water_days`: seven days, today last. The zones' times are added up, and a run counts for the day it started. An open run counts until
  now, but at most for the zone's maximum time.
- `online`: from the device's [`status`](../architecture/mqtt-contract.md#status). `null` if it never reported one.

## Screens

- All: the bar at the top.
- Home: next runs, zones, last seven days, recent activity, "Stop all".
- Garden: the controller with its state, "Rename zones", and on the phone "Set up again".
- Schedule: the list from [US-10](US-10-schedule-screens.md).
- Profile: name, email and "Log out".

## Data

`devices.online`. The days are added up from `zone_runs`.

## Tasks

API

- [x] `next_runs` and `water_days`; tests
- [x] `online` from the device's status, also in the simulated device; tests

Firmware

- [x] Status and last will
- [ ] Flash the real controller

Shared client

- [x] Texts, colours, icons, demo data; tests

Mobile

- [x] Menu, bar at the top, Home, Garden, Profile; tests

Web

- [x] Menu, bar at the top, Home, Garden, Profile; tests

## Depends on

- US-08, US-10, US-11, US-12
