# US-04: Dashboard with demo data

> **Plane:** VLS-4 · priority: medium · labels: feature, area/mobile, area/web

**As a** signed-in user, **I want** a dashboard that shows my controller and lets me start and stop zones, **so that** we can agree on
how watering control looks and feels before it is connected to a real device.

## Scope

In:

- The dashboard on mobile and web, fully usable on demo data.
- The interface the real data will use later.

Out:

- Any API or MQTT work. **Nothing here can move a real valve.**
- Adding devices, editing schedules, more than one device.

## Acceptance criteria

1. **At a glance.** Given I am signed in, when the dashboard opens, then I see the controller's name, whether it is online, its 8
   zones, the next scheduled run and recent activity.
2. **Demo label.** Then a visible "Demo data" label shows that nothing is real.
3. **Start a zone.** Given a zone is off, when I start it, then I pick a duration (10 minutes by default). It shows "Starting…", then
   "Opening master valve", then "On" with the time left.
4. **Stop a zone.** Given a zone is on, when I stop it, then it shows "Stopping…", then "Off".
5. **Stop all.** Given any zone is on or waiting, when I press "Stop all", then every zone stops, without a confirmation. The button
   is reachable without scrolling.
6. **Time runs out.** Given a zone is on, when its time ends, then it turns off by itself and appears in recent activity.
7. **Master valve.** Given zone 1 is the master, then it is marked as such, can't be started by itself, and is on while any other
   zone is on or waiting.
8. **Offline.** Given the controller is offline, then I see when it was last seen, controls are disabled with the reason, and zone
   states are marked as last known.
9. **Command fails.** Given the device doesn't answer, when 5 seconds pass, then the zone returns to its last known state and I can
   try again.
10. **Loading, empty, error.** Then loading shows placeholders in the final layout, no controller shows an invitation to add one, and
    an error offers "Try again".
11. **Every state can be shown.** In development builds, I can switch the demo between normal, offline, failing, empty, loading and
    error.
12. **Accessible.** Then state is never shown by colour alone, screen readers announce changes, and the web version works from 375 px
    and by keyboard.

## API

None. Both apps use one interface in the shared package, so replacing the demo changes no screen:

```ts
type ZoneState = "off" | "waiting" | "on";

interface Zone {
  number: number;          // 1 to 8
  name: string;
  state: ZoneState;        // what the device last reported
  isMaster: boolean;
  endsAt: string | null;   // UTC
}

interface DashboardSnapshot {
  device: { id: string; name: string; online: boolean; lastSeenAt: string } | null;
  zones: Zone[];
  nextRun: { scheduleName: string; startsAt: string } | null;
  activity: { id: string; zoneNumber: number; kind: "on" | "off"; source: "app" | "button" | "schedule"; at: string }[];
}

interface DashboardSource {
  subscribe(onChange: (snapshot: DashboardSnapshot) => void, onError: (error: Error) => void): () => void;
  startZone(zone: number, seconds: number): Promise<void>;  // rejects if the device doesn't answer
  stopZone(zone: number): Promise<void>;
  stopAll(): Promise<void>;
}
```

"Starting…" and "Stopping…" belong to the screen: they show while a call is open. The three zone states are the ones in the v1 MQTT
contract.

## Screens

- **Mobile**: logo, controller name and status at the top, then the next run, one card per zone and the activity. "Stop all" stays fixed at
  the bottom.
- **Web**: the same order, zones in two columns that narrow to one, activity beside them. "Stop all" stays at the bottom of the window.
- Starting a zone asks for 5, 10, 20, 30 or 60 minutes.
- "Profile", in the [main menu](US-13-main-menu.md), leads to a small page with the user's name, email and "Log out".
- Zone names are demo names such as "Front lawn" and "Roses".

## Data

None.

## Security notes

- The dashboard is behind sign-in, like the real one.
- The production build has no switch for demo states.

## Tasks

Shared client

- [x] `DashboardSource` interface and types
- [x] Demo version: timers, master valve delay of 5 seconds, failure and offline modes, with tests on a fake clock

Mobile

- [x] Dashboard screen with zone tile, duration picker and "Stop all"
- [x] Loading, empty, error and offline states; demo switch in development; tests

Web

- [x] Dashboard page with the same parts, responsive and usable by keyboard
- [x] Loading, empty, error and offline states; demo switch in development; tests

Review

- [ ] Try both on a phone and a laptop, and note what to change before the real version

## Depends on

- US-02 for sign-in. The demo source and the screens can start earlier.
