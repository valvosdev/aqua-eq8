# US-06: Live updates from the controller

> **Plane:** VLS-16 · priority: high · labels: feature, area/api, area/mobile, area/web

**As a** member of an account, **I want** the apps to hear at once what my controller reports, **so that** I see what the valves really
do, also when someone else, a button or a schedule switched them.

## Scope

In:

- A stream from the API with every change to the account's devices, zones and commands.
- The shared part of both apps that reads it, notices when it is dead, and connects again.

Out:

- The dashboard on real data: the next story. Nothing changes on screen yet.
- "Waiting for the master valve" and online or offline: the firmware doesn't report them yet.
- Push notifications while the app is closed.

## Acceptance criteria

1. **Start.** Given I am signed in, when an app opens the stream, then the first event is a `snapshot` with all my devices and zones.
2. **A zone changes.** Given the stream is open, when the device reports a zone on or off, whoever switched it, then a `device` event with
   the device's whole state arrives within 500 ms for 95 of 100 changes.
3. **A command changes.** When a command of the account is sent, done or failed, then a `command` event arrives, also in the other apps
   of the account.
4. **Only mine.** Then I never receive anything of another account.
5. **Alive.** Given nothing happens, then a `ping` arrives every 25 seconds. Without any data for 60 seconds the app drops the
   connection and opens a new one.
6. **Connection lost.** Then the app knows at once that what it shows may be old, and tries again after about 1, 2, 4 … up to 30
   seconds. The new connection starts with a `snapshot`, so nothing is missed.
7. **Ten minutes.** Then the server ends the stream after 10 minutes, and the app opens the next one at once with a fresh access token,
   without showing it as a lost connection.
8. **Signed out.** Given my session ends, by signing out, a password reset or a block, then the server ends its streams within 25
   seconds.
9. **Many streams.** Given 10 streams of one user are open, when an eleventh opens, then the oldest ends.
10. **Restart.** Given streams are open, when the API stops, then it ends them at once instead of waiting for them.
11. **Redis fails.** Given Redis was away, when it is back, then every stream gets a new `snapshot`. Meanwhile, changes handled by the
    same API replica still arrive.

## API

`GET /api/v1/stream`, signed in, answers `text/event-stream`:

```
event: snapshot
data: {"devices":[…]}

event: device
data: {"id":"…","name":"Garden","last_seen_at":"…","zones":[…]}

event: command
data: {"id":"…","kind":"on","zone_number":3,"status":"done",…}

event: ping
data: {}
```

Devices and commands look exactly as in [US-05](US-05-zone-commands.md#api). A `device` event always holds the whole device, so events
can be dropped or repeated without harm. Several changes in quick succession may arrive as one event with the latest state. A client
ignores events it doesn't know.

Without a session the answer is `401`, as everywhere.

## Data

No new tables. One Redis channel carries the ids of what changed, never the data itself.

## Security notes

- Every event is read from the database with the account's filter, at the moment it is sent.
- The access token goes in the header, never in the address, where logs would keep it. That is why the web app reads the stream with
  `fetch`: the browser's `EventSource` can't send headers.
- An open stream checks its session with every ping.

## Tasks

API

- [x] Publish changes after they are saved
- [x] Hub: Redis channel, subscriptions per account, a new snapshot after Redis was away
- [x] `GET /stream` with ping, end after 10 minutes, session check, limit per user, end at shutdown
- [x] Tests, including one through Redis
- [x] Measure criterion 2: 95 of 100 within 208 ms on 29 Dec 2026, everything on one laptop

Shared client

- [x] Reader for the event format
- [x] Connection: refresh of the access token, silence, waiting times, clean end
- [x] Typed events
- [x] Tests on a fake clock

Mobile and web

- [x] Give the shared client a `fetch` that can read a stream
- [x] Try it in a browser, in the iOS simulator and in the Android emulator

## Depends on

- US-02, US-05
