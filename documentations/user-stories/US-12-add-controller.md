# US-12: Add a controller

> **Plane:** VLS-22 · priority: high · labels: feature, area/api, area/mobile, area/web, area/firmware

**As an** owner, **I want** to connect my controller to my Wi-Fi and my account with my phone, **so that** nobody has to type commands on a
server for me.

## Scope

In:

- Finding the controller over Bluetooth, giving it the Wi-Fi and its settings, and waiting until it reports to the server.
- The same steps again for a controller that is already in the account: after a factory reset or with a new Wi-Fi. Its zone names and
  schedules stay.
- Firmware: another try after wrong Wi-Fi details, and settings that work without a restart.

Out:

- Setting up from the web app: Safari and Firefox have no Bluetooth for websites. The web app points to the phone app.
- More than one controller per account. The dashboard shows one.
- Removing a controller from an account, or moving it to another.
- A PIN and a certificate per controller ([Security](../architecture/security.md#device-identity)). Until then every controller has the same
  PIN, so set up a controller only where nobody else is waiting to do it.
- Choosing the master valve in the app.

## Acceptance criteria

1. **Start.** Given I am owner and have no controller, then the dashboard on the phone offers "Add a controller".
2. **Find it.** Given the controller is new or was reset, and Bluetooth is on, when I search, then I see it within 15 seconds by its name,
   such as `VALVOS_AQUA8_3F2A`. With several nearby I choose one.
3. **PIN.** When I enter a wrong PIN, then I am told, and can try again. Nothing was sent to the controller.
4. **Wi-Fi.** Then I see the networks that the controller itself receives, strongest first, and can also type a name.
5. **Wrong Wi-Fi password.** Given the password is wrong, then I am told within 60 seconds and can enter it again, without resetting the
   controller.
6. **Done.** Given the Wi-Fi is right, then I am told once the server has heard from the controller, normally within 60 seconds, and
   its dashboard opens. If nothing is heard within 2 minutes, I am told what to check.
7. **Wi-Fi details aren't kept.** Neither the name nor the password of my Wi-Fi is stored by the app or sent to our server. See below.
8. **Again.** Given my account has a controller, when I choose "Set up again" on the Garden page, then the same steps connect it, and zone
   names, schedules, master valve and history are as before.
9. **Interrupted.** Given setup stops halfway, when I start again, then it continues with the same controller and doesn't add a second.
10. **Bluetooth off or not allowed.** Then I am told which of the two, and what to do.
11. **Time zone.** Then the controller uses the time zone of its [location](US-14-locations.md) at once, without a restart. The phone's is
    suggested for a new location.
12. **Not the owner.** Then an operator or viewer isn't offered this, and the API answers `not_allowed`.
13. **Web.** Then the web app says that the phone app adds controllers, and shows the controller without a reload once it is there.

## Wi-Fi details aren't kept

The name and the password go from the phone to the controller, inside the encrypted Bluetooth session, and nowhere else.

- They live only in the memory of the setup screen, and are cleared when the controller has accepted them or the screen closes.
- Never in storage, in an address inside the app, in a log, in an error text, or in a request to our API.
- The fields turn off autofill, suggestions and spelling, so that neither the password manager nor the keyboard is offered them.
- Espressif's iOS library can log both. That is off unless `enableLogs` is called, which we never do.
- A test fails if the values reach the network, the app's storage or the console.

The **controller** has to keep them, to connect again after a power cut. They can be read from its flash until flash encryption is on
([Security](../architecture/security.md#device-identity)). A factory reset erases them.

## How it works

```mermaid
sequenceDiagram
    actor U as Owner
    participant App as Phone app
    participant C as Controller
    participant API
    App->>C: Search over Bluetooth (VALVOS_AQUA8_…)
    U->>App: PIN
    App->>C: Encrypted session (Security 2)
    App->>API: POST /devices, only the first time
    App->>API: POST /devices/{id}/setup
    API-->>App: Broker address, ids, time zone, master
    App->>C: custom-config: that answer, unchanged
    App->>C: Which networks do you receive?
    U->>App: Network and password
    App->>C: Wi-Fi details
    C-->>App: Connected
    C->>API: First report, over MQTT
    API-->>App: Live update: controller reported
```

The settings go first: the controller connects to the broker as soon as it has Wi-Fi, and reads them then.

### What the firmware expects

| | |
| --- | --- |
| Transport | Bluetooth LE, Espressif's provisioning protocol |
| Name | `VALVOS_AQUA8_` and the last 4 digits of the MAC address |
| Security | Version 2 (SRP6a, AES-GCM). Versions 0 and 1 are switched off |
| User name | `valvos`. Not `wifiprov`, the default of Espressif's tools: that looks like a wrong PIN |
| PIN | The same on every controller for now; in `firmware/main/firmware.c` |
| Own endpoint | `custom-config`: JSON with `tenant_id`, `device_id`, `mqtt_url`, `timezone`, `master_ch`, `master_delay` |
| When | Only without Wi-Fi details: new, or after holding the status button for 10 seconds |

## API

`POST /devices` with `{"name":"Garden","location_id":"…"}` answers `201` with the device, as in `GET /devices/{id}`. The server makes up its ids.

`POST /devices/{id}/setup`, without a body, answers `200` with what the controller has to be told:

```json
{
  "tenant_id": "…", "device_id": "…", "mqtt_url": "mqtts://broker.example.com:8883",
  "timezone": "GMT0BST,M3.5.0/1,M10.5.0", "master_ch": 0, "master_delay": 5
}
```

| Code | Status | When |
| --- | --- | --- |
| `invalid_device_name` | 400 | Empty, more than 40 characters, or control characters |
| `not_allowed` | 403 | Not the owner |
| `device_not_found` | 404 | Unknown or not yours |
| `location_not_found` | 404 | Unknown or not yours |
| `device_exists` | 409 | The account has a controller |
| `location_missing` | 409 | Setup of a controller without a location |
| `setup_unavailable` | 503 | The server has no `AQUA_DEVICE_MQTT_URL` |

## Screens

- Phone: one page with the steps find, PIN, Wi-Fi, waiting. "Back" leaves it and ends the Bluetooth connection.
- Bluetooth needs the app itself: in Expo Go the page says so.

## Data

No new tables. The `mqtt_tenant_id` of a device added in the app is the account's id, and its `mqtt_device_id` the device's id.

## Security notes

- Knowing an id is not enough to control a controller, but every controller still has the same certificate. See
  [Device identity](../architecture/security.md#device-identity) for what is needed before a second customer.
- Anyone within Bluetooth range who knows the PIN can set up a controller that is waiting. It then belongs to their account, and never
  shows up in the owner's.
- A controller connects only to a broker whose certificate comes from the authority built into its firmware.

## Tasks

API

- [x] Both endpoints, setting, time zone table; tests

Firmware

- [x] Another try after wrong Wi-Fi details; time zone and master at once; no Wi-Fi name in the log

Shared client

- [x] The steps, texts, tests

Mobile

- [x] Page, links, Bluetooth library, permissions, tests
- [x] Builds for iOS and Android

Web

- [x] Text, test

Review

- [ ] Set up a real controller with a real iPhone and a real Android phone

## Depends on

- US-06, US-07
- The real broker's certificate signed again with its host name (US-05), before the API can hear a real controller
