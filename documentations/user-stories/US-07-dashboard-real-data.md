# US-07: Dashboard with real data

> **Plane:** VLS-17 · priority: high · labels: feature, area/mobile, area/web

**As an** owner of a controller, **I want** the dashboard to show and switch my real zones, **so that** I can water from my phone or
laptop and trust what I see.

## Scope

In:

- The dashboard of [US-04](US-04-dashboard-mocked.md) on the API of [US-05](US-05-zone-commands.md) and the stream of
  [US-06](US-06-live-updates.md), on mobile and web.

Out:

- Next run and recent activity: the API has neither schedules nor history yet. The dashboard leaves them out instead of showing
  "Nothing scheduled", which could be wrong.
- Whether the controller is online: today's firmware doesn't report it. The dashboard shows when the controller last reported.
- More than one controller: the dashboard shows the first one of the account.
- Adding a controller in the app, and changing names of zones.

## Acceptance criteria

1. **My zones.** Given I am signed in and have a controller, when the dashboard opens, then I see its name, its 8 zones as the
   controller last reported them, and when that was. Nothing is labelled "Demo data".
2. **Start.** Given a zone is off, when I start it for 10 minutes, then it shows "Starting…" until the controller reports it on, then
   "On" with the time left.
3. **Stop.** Given a zone is on, when I stop it, then it shows "Stopping…" until the controller reports it off.
4. **Stop all.** When I press "Stop all", then it is sent, also if every zone looks off or live updates are down.
5. **Someone else.** Given a zone is switched from another phone or with its button, then my dashboard shows it within a second,
   without a reload.
6. **No time known.** Given a zone was opened by a button or a schedule, then it shows "Started at the controller" instead of a time.
7. **No answer.** Given the controller doesn't answer, then the zone returns to what was last reported, with the reason, and I can try
   again.
8. **Stopped while starting.** Given a zone is starting, when I press "Stop all", then it stays off and no error is shown for it.
9. **Connection lost.** Given live updates stop, then the dashboard says so with the time of the last update, marks zone states as
   last known, hides the time left and disables "Start". Stopping can still be tried. When the connection is back, all of that ends by
   itself.
10. **Answer without live updates.** Given I send a command and live updates stop, then the result is still shown.
11. **First load fails.** Given the server can't be reached when the dashboard opens, then an error offers "Try again", and the
    dashboard also appears by itself once the server is back.
12. **In the background.** Given the app is in the background or the browser tab is hidden, then it keeps no connection open. When I
    return, it shows the current state.
13. **Master valve.** Then the master zone shows "State not reported": the firmware sends nothing when it opens or closes.
14. **No controller.** Given my account has none, then I see "No controller yet".
15. **Demo.** Then only development builds can switch to demo data, and it is labelled.

## API

Nothing new: `GET /stream`, `GET /devices`, `POST /devices/{id}/zones/{n}/commands`, `POST /devices/{id}/stop`, `GET /commands/{id}`.

The result of a command comes over the stream. The app also asks `GET /commands/{id}` every 2 seconds until it is settled.

## Screens

As in US-04, except:

- Under the controller's name: "Live", and "Last report from the controller: Today, 10:31".
- Without a connection: "Reconnecting… Last updated: Today, 10:31".
- No "Next run" and "Recent activity" until there is data for them.

## Data

None.

## What stops the water

Nothing here changes it: [the API and the controller](US-05-zone-commands.md#what-stops-the-water) close a zone, not the app.

## Security notes

- What is shown is kept in memory and is gone after signing out.

## Tasks

Shared client

- [x] API version of `DashboardSource`, with tests
- [x] Live updates report a failed connection and when the server was last heard
- [x] Texts for the error codes of US-05

Mobile

- [x] Real data on the dashboard, connection state, background, tests

Web

- [x] Real data on the dashboard, connection state, hidden tab, tests

Review

- [x] Try both against the local API and the simulated device
- [ ] Try both with the real device, coils unplugged, after the open checks of US-05

## Depends on

- US-04, US-05 and US-06
