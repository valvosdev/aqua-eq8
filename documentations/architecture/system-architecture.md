# System architecture

Legend: 🟢 exists today · 🟣 new, to be built · 🟠 open question

## Goal

Someone signs in on their phone or in a browser, sees their irrigation controller, opens or closes a zone, and sees what the
valve really did within about a second. Watering keeps working when the internet, the backend or the phone is off.

## What exists today

| Part | State |
| --- | --- |
| Hardware | 🟢 Working PCB: ESP32-C3, 8 zones at 24 VAC, 8 zone buttons and a status button |
| Firmware | 🟢 Zones, master valve with delay, 4 schedule slots, Wi-Fi setup over BLE, MQTT over mutual TLS |
| Broker | 🟢 Mosquitto 2.0 on Kubernetes |
| Control | 🟢 By hand: `mosquitto_pub` and the scripts in `deployment/` |
| Backend `api/` | 🟢 Accounts and sign-in; starting and stopping zones over MQTT ([US-05](../user-stories/US-05-zone-commands.md)) |
| `mobile/`, `web/` | 🟢 Sign-in, and a dashboard on demo data |

The root README also describes OTA updates, telemetry, Secure Boot, Flash Encryption and a certificate per device. **None of
these is built or switched on yet.**

## The parts

```mermaid
flowchart LR
    M["Mobile app 🟣<br/>Expo / React Native"]
    W["Web app 🟣<br/>React + Vite"]
    A["Go API 🟣<br/>one or more replicas"]
    P[("PostgreSQL 🟣<br/>source of truth")]
    R[("Redis 🟣<br/>fan-out, rate limits")]
    B["Mosquitto 🟢"]
    D["Aqua:eq8 device 🟢"]
    E["Email 🟣<br/>Brevo or any SMTP"]

    M -- "REST" --> A
    W -- "REST" --> A
    A -- "SSE, live updates" --> M
    A -- "SSE, live updates" --> W
    A --- P
    A --- R
    A -- "commands, QoS 1" --> B
    B -- "state, telemetry" --> A
    B <-- "MQTT over TLS" --> D
    A --> E
    M -. "BLE, Wi-Fi setup" .-> D
```

- **The apps never talk to the broker.** Every command passes the API, which checks who is asking.
- **PostgreSQL is the truth** for users, devices, schedules and history. Redis holds nothing that can't be lost.
- **The device is the truth for valves.** The API reports what the device said, never what it was asked to do.

## Opening a zone

```mermaid
sequenceDiagram
    participant App as Mobile / web
    participant API as Go API
    participant DB as PostgreSQL
    participant MQ as Mosquitto
    participant Dev as Device

    App->>API: POST /devices/{id}/zones/3/commands (on, 10 min)
    API->>API: Signed in? Member of the account? Device online?
    API->>DB: Save command: pending
    API->>MQ: Publish zone command, QoS 1
    API-->>App: 202 with command_id
    MQ->>Dev: Deliver
    Dev->>MQ: State: zone 3 waiting (master valve opens)
    MQ->>API: State
    API->>DB: Command acknowledged, zone waiting
    API-->>App: SSE zone waiting
    Note over Dev: master delay, 5 s by default
    Dev->>MQ: State: zone 3 on
    MQ->>API: State
    API->>DB: Command done, zone on
    API-->>App: SSE zone on
```

What the user sees at each point:

| Moment | App shows |
| --- | --- |
| Tapped, waiting for the device | "Starting…" on that zone only |
| Device is waiting for the master valve | "Opening master valve" |
| Device reports on | On, with time left |
| Device offline when tapped | `409 device_offline`: nothing is sent and the app says so |
| No answer within 5 s | Command `failed`; the zone returns to its last reported state |

Commands are **never retained or queued for an offline device**. A valve must not open an hour later because a message waited.

The "waiting" state, acknowledgements and refusing with `device_offline` need [firmware additions](mqtt-contract.md#v1-additions). Until then, the API
confirms a command only from the `zone_on` and `zone_off` events, allows for the master delay in its timeout, and a command to a
device that is off ends as `no_answer`.

## Schedules

Schedules **run on the device**, so watering doesn't depend on the internet. The API stores what the user wants, sends it to the
device and marks it saved when the device confirms. On every connection the device reports what it has, and the API resends what
differs. Details: [Backend](backend.md#schedules).

The firmware has 4 slots. Each has up to 8 steps, a pause between steps, and one start time on
chosen weekdays, by the device's own clock in the time zone of its [location](../user-stories/US-14-locations.md). Moments are stored in UTC, schedules as
wall time, because a schedule for 01:00 stays at 01:00 when the clocks change.

## Environments

Local on Docker Compose, then development and production on Kubernetes with Helm. Production is on `valvos.dev`. The two share no
database, broker or secret. Details: [Deployment and hosting](deployment.md).

The simulated device (`make simulator` in `api/`) is a small Go program that speaks the [MQTT contract](mqtt-contract.md), so nobody needs to open a real valve
to test.

## Decisions

| # | Decision | Why | Status |
| --- | --- | --- | --- |
| D1 | 5 wrong passwords lock the account for 15 minutes; a password reset unlocks it at once | Stops guessing, without letting a stranger block someone for good | Decided 29 Dec 2026 |
| D2 | Web is a React + Vite SPA in TypeScript | Shares API client and types with mobile; only static files to host | Decided 29 Dec 2026 |
| D3 | Registering creates a personal account that owns devices; members and roles exist in the model, invitations come later | Sharing later needs no data migration | Decided 29 Dec 2026 |
| D4 | Mobile is Expo / React Native in TypeScript | One codebase for iOS and Android | Proposed |
| D5 | Commands over REST, live updates over SSE; no WebSocket in v1 | Updates flow one way; plain HTTP passes proxies | Proposed |
| D6 | Keep Mosquitto and the `tenant/…/device/…` topics the firmware uses | They work on real devices. The README's `aquaeq8/…` topics were never built | Proposed |
| D7 | Redis for fan-out between API replicas; no NATS | One fewer system. Lost messages are repaired by a snapshot on reconnect | Proposed |
| D8 | Schedules run on the device | Local first | Proposed; built in US-09 |
| D9 | Email confirmation and reset use 6-digit codes | Works the same on phone and web, with no deep links | Proposed |
| D10 | Open source and open hardware, plus paid hosting by valvos.dev. One codebase; hosting differs only in settings | People without the knowledge to run a server can still use it | Decided 29 Dec 2026 |
| D11 | Brevo sends the hosted service's email | Known to work, quick to start | Decided 29 Dec 2026 |
| D12 | SMTP is supported beside Brevo, and email texts live in the repo | Self-hosters shouldn't need a Brevo account | Decided 29 Dec 2026 |
| D13 | Production is on `valvos.dev`, with a separate development environment | One domain for app and API, which web sign-in needs | Decided 29 Dec 2026 |
| D14 | Docker images and one Helm chart; Docker Compose for small self-hosted setups | | Decided 29 Dec 2026; Compose and layout proposed |
| D15 | No Cloudflare for now: a plain public entry for production | Fewer moves now; the host names still fit Cloudflare later | No Cloudflare: Decided 29 Dec 2026; entry server proposed |
| D16 | Schedules have weekdays | Watering every day is rarely right | Decided 29 Dec 2026 |
| D17 | The app's schedules replace what a controller has. On the first connection with the new firmware, old ones are cleared | One truth; the old ones were typed by hand | Decided 29 Dec 2026 |
| D18 | The server makes up a controller's ids, and the app gives them to it over Bluetooth. No claim code: being next to a waiting controller and knowing its PIN is the proof | Nothing to register at the factory; works the same for people who build their own | Proposed; built in US-12 |
| D19 | The app doesn't store the user's Wi-Fi name or password, and the server never gets them | Only the controller needs them | Decided 30 Dec 2026 |

## Open questions

| # | Question | Leaning | Needed by |
| --- | --- | --- | --- |
| ~~O1~~ | ~~Which email provider?~~ | Answered: Brevo, D11 | |
| ~~O2~~ | ~~Public hostnames~~ | Answered: `valvos.dev`, D13 | |
| ~~O3~~ | ~~How does an account claim a device?~~ | Answered: being next to it and knowing its PIN, D18 | |
| 🟠 O4 | How do devices get firmware updates and new certificates? | OTA over HTTPS; the partition table already has two app slots | Before [FW-04](../findings/firmware-2026-12.md) is due |
| 🟠 O5 | Which language(s) do the apps ship in? | English first, with all text in translation files | US-01 screens |
| 🟠 O6 | Is MIT still the right licence for everything? | See below | Before outside contributions |
| 🟠 O7 | Where does production run once people pay? | A cloud host before the first paying customer | Before selling |
| 🟠 O8 | How does the mobile app reach a self-hosted instance? | A "Use my own server" option on the sign-in screen; `api.valvos.dev` is the default | Before the store release |

### O6: licence

The repo is public and entirely under MIT. MIT lets any company host this commercially, closed, without giving anything back, in direct
competition with our paid hosting. A common choice for this model, to be confirmed with a lawyer:

| Part | Leaning | Why |
| --- | --- | --- |
| API and web app | AGPL-3.0 | Free to use and host, but whoever offers a changed version as a service must publish the changes |
| Firmware, shared client, mobile app | MIT or Apache-2.0 | Easy to reuse, and no conflict with app store terms |
| Hardware | CERN-OHL-S or CERN-OHL-P | Written for hardware; MIT covers drawings poorly |

Changing is simple while there is one author, and hard once others contribute. What is already published stays available under MIT.

## Order

First FND-01 and FND-02, then US-01 to US-04, with FND-03 and FND-04 beside them. After these stories:

1. MQTT gateway in the API, plus the simulated device: [US-05](../user-stories/US-05-zone-commands.md).
2. Firmware contract v1: state snapshot, online/offline, acknowledgements, maximum run time.
3. A certificate per device and broker access rules.
4. Device pairing, delivering broker address and certificates, then the real dashboard replacing the mock.
5. Schedules, then sharing an account.
