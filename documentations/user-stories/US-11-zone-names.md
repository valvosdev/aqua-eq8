# US-11: Zone names

> **Plane:** VLS-21 · priority: medium · labels: feature, area/api, area/mobile, area/web

**As an** owner of a controller, **I want** to give its zones names, **so that** I start "Front lawn" and don't have to remember that it is
zone 2.

## Scope

In:

- One page with the names of all eight zones, on mobile and web.

Out:

- The name of the controller itself.
- Photos, colours, the order of zones and their maximum time.

## Acceptance criteria

1. **Rename.** Given I am owner or operator, when I change names and save, then the dashboard, the schedules and the recent activity show
   the new names without a reload, also for other members who have the app open.
2. **All at once.** Then I can change several names and save them together: either all are saved or none.
3. **Back to the number.** Given I empty a name, when I save, then the zone is called "Zone 2" again.
4. **Too long.** Given a name has more than 40 characters, when I leave the field or save, then it says so there and nothing is saved.
5. **Master.** Then the master zone can be renamed too.
6. **Someone else.** Given another member renames a zone while I have the page open, when I save other names, then their name stays.
7. **Running water.** Given a zone is on, then renaming it changes nothing about the watering.
8. **Failure.** Given the server can't be reached, when I save, then I am told and what I typed stays.
9. **Viewer.** Then a viewer isn't offered the page, and the API answers `not_allowed`.
10. **Not mine.** Then somebody else's controller is not found.

## API

`PATCH /devices/{id}/zones` changes only the zones it lists:

```json
{ "zones": [{ "number": 2, "name": "Front lawn" }, { "number": 3, "name": "" }] }
```

Names are trimmed. An empty one becomes "Zone 3". Two zones may have the same name. It answers `200` with the device, as in
`GET /devices/{id}`.

| Code | Status | When |
| --- | --- | --- |
| `invalid_zone_name` | 400 | More than 40 characters or control characters; `number` says which |
| `not_allowed` | 403 | Viewer |
| `device_not_found`, `zone_not_found` | 404 | Unknown or not yours; number not 1 to 8 |

## Screens

- "Rename zones" with the zones on the dashboard opens a page with a field for each zone, labelled with its number.
- A zone without a name of its own has an empty field.
- Saving returns to the dashboard.

## Data

Nothing new: `zones.name` exists. The controller doesn't know the names, so nothing is sent to it.

## Tasks

API

- [x] Endpoint, checks, live update; tests

Shared client

- [x] Renaming in the source and the demo, the form, texts; tests

Mobile

- [x] Page and link, test

Web

- [x] Page and link, test

Review

- [x] Try it against the local API

## Depends on

- US-07
