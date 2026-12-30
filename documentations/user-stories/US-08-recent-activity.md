# US-08: Recent activity

> **Plane:** VLS-18 · priority: medium · labels: feature, area/api, area/mobile, area/web

**As an** owner of a controller, **I want** to see which zones were watered, when, for how long and by whom, **so that** I know whether
the garden got its water without having watched.

## Scope

In:

- The API records every watering that a controller reports.
- The dashboard shows the last 10 of them, on mobile and web.

Out:

- A page with the whole history, filters, charts and water use.
- Whether a button or a schedule opened a zone: the firmware doesn't say which.
- The master valve: the firmware doesn't report it.

## Acceptance criteria

1. **From the app.** Given I start a zone in the app, when the controller reports it on, then the activity shows "Zone 3 turned on" with
   the time and "You".
2. **Finished.** Given that zone closes, then the same entry becomes "Zone 3 watered for 10 min".
3. **Someone else.** Given another member of the account starts a zone, then I see that person's name.
4. **At the controller.** Given a zone is opened by its button or a schedule, then the entry says "Button or schedule".
5. **Only what happened.** Given the controller never reports a zone on, then there is no entry.
6. **Once.** Given the controller's message arrives twice, then there is still one entry.
7. **Late answer.** Given a start was given up with "no answer" and the zone opens after all, then there is an entry, shown as "App".
8. **Newest first.** Then the list has at most 10 entries, the newest at the top, and changes without a reload.
9. **Nothing yet.** Given nothing was watered since this version was installed, then it says "Nothing yet".
10. **Not mine.** Then nobody sees the activity of another account.

## API

A device, in `GET /devices`, `GET /devices/{id}` and on the stream, also has:

```json
"activity": [
  { "id": "…", "zone_number": 3, "source": "app", "user": { "id": "…", "name": "Ana Pop" },
    "started_at": "2027-04-02T06:31:10Z", "ended_at": "2027-04-02T06:41:10Z" }
]
```

`source` is `app` or `controller`. `user` is empty for `controller`, after a late answer, and once that user is deleted. `ended_at` is
empty while the zone is on.

## Screens

- **Web**: beside the zones. **Mobile**: under the zones.
- An entry: "Zone 3 watered for 10 min", and below it "Today, 10:31 · You". Under a minute it says "less than a minute".

## Data

`zone_runs`: `device_id`, `zone_number`, `source`, `user_id`, `started_at`, `ended_at`. At most one run per zone is open.

This replaces the planned table `device_events`: a pair of start and end is what people ask about.

Times are when the API heard the report. What a controller reports while the API or the broker is down is lost, so such a watering is
missing, or its end is recorded with the next "off".

## Security notes

- Members of an account see each other's names here. Deleting a user removes the name.

## Tasks

API

- [x] Table, recording, the last 10 with each device; tests

Shared client

- [x] Activity as waterings, also in the demo; texts; tests

Mobile

- [x] Recent activity on real data, test

Web

- [x] Recent activity on real data, test

Review

- [x] Try it against the local API and the simulated device

## Depends on

- US-05, US-06 and US-07
