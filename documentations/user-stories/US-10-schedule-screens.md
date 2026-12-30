# US-10: Schedule screens

> **Plane:** VLS-20 · priority: high · labels: feature, area/mobile, area/web

**As an** owner of a controller, **I want** to see and change its schedules on my phone or computer, **so that** the garden is watered
without me.

## Scope

In:

- A list of the four schedules, and a form to change one, on mobile and web.
- The next run on the dashboard.

Out:

- Starting a schedule from the app, a calendar, and weather.
- Changing the time zone.

## Acceptance criteria

1. **List.** Then I see four schedules with name, days, start time, zones and total time. An empty one says "Not set up".
2. **Change.** Given I am owner or operator, when I change name, days, start time, zones, their times or the pause and save, then the
   list shows it, first as "Waiting for the controller" and then without that note, with no reload.
3. **On and off.** Then I can switch a schedule off without losing its content.
4. **Clear.** When I clear a schedule, then I am asked once, by its name, before it goes.
5. **Mistakes.** Given something is missing or impossible, when I save, then the field says how to fix it and nothing is lost.
6. **Overlap.** Given a schedule starts while another one is still running that day, then I see a warning that it will be skipped. I can
   still save it.
7. **Master.** Then the master zone can't be chosen.
8. **Next run.** Then the dashboard shows "Lawn, tomorrow 06:30" in the controller's time, "Nothing planned" if no schedule will start,
   and nothing at all if it isn't known.
9. **Controller silent.** Given a schedule has been waiting for over 2 minutes, then I see that the controller hasn't confirmed it.
10. **Viewer.** Then a viewer sees the schedules but can't change them.

## API

From [US-09](US-09-schedule-sync.md). Nothing new, except perhaps the controller's time zone in a form the apps can show.

## Screens

- **Web**: "Schedules" in the navigation: a list, with the form on its own page.
- **Mobile**: a "Schedules" tab with the same list, and the form as a screen.

## Tasks

Shared client

- [ ] Schedules in the source and the demo, saving, description of days and times, overlap check, texts; tests

Mobile

- [ ] List, form, next run; tests

Web

- [ ] List, form, next run; tests

Review

- [ ] Try it against the local API and the simulated device

## Depends on

- US-07 and US-09
