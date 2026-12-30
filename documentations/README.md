# Aqua:eq8 documentation

Definitions, architecture and user stories for the whole system: device, backend, mobile app and web app.
Nothing described as 🟣 is built yet.

Aqua:eq8 is open source and open hardware. Anyone can host it; valvos.dev will also offer paid hosting.

Legend: 🟢 exists today · 🟣 new, to be built · 🟠 open question

## Architecture

| Document | What it answers |
| --- | --- |
| [System architecture](architecture/system-architecture.md) | What the parts are, how a tap in the app opens a valve, what we decided and what is still open |
| [Backend](architecture/backend.md) | Go layers and modules, REST API, database, how commands run concurrently |
| [Mobile and web](architecture/clients.md) | App structure, shared code, screens, sessions, live updates |
| [MQTT contract](architecture/mqtt-contract.md) | Exact topics and payloads the firmware handles today, and what v1 adds |
| [Deployment and hosting](architecture/deployment.md) | Self-hosted and paid hosting, domains, email, Docker, Helm, environments |
| [Security](architecture/security.md) | Sign-in rules, who may do what, device identity, known gaps |

## User stories

| Story | Summary | Depends on |
| --- | --- | --- |
| [US-01 Registration](user-stories/US-01-registration.md) | Sign up with name, email and password, confirm the email with a code | FND-01, FND-02 |
| [US-02 Login](user-stories/US-02-login.md) | Sign in, stay signed in, lock after 5 wrong passwords | US-01 |
| [US-03 Forgot password](user-stories/US-03-forgot-password.md) | Set a new password with an emailed code | US-01, US-02 |
| [US-04 Dashboard (mocked)](user-stories/US-04-dashboard-mocked.md) | Watering dashboard on demo data | US-02 |
| [US-05 Zone commands](user-stories/US-05-zone-commands.md) | Start and stop zones through the API and MQTT | US-02, FW-02, FW-03 |
| [US-06 Live updates](user-stories/US-06-live-updates.md) | The apps hear at once what the controller reports | US-05 |
| [US-07 Dashboard with real data](user-stories/US-07-dashboard-real-data.md) | Show and switch the real zones | US-04, US-05, US-06 |
| [US-08 Recent activity](user-stories/US-08-recent-activity.md) | Which zones were watered, when, for how long and by whom | US-05, US-06, US-07 |
| [US-09 Schedules on the controller](user-stories/US-09-schedule-sync.md) | Save schedules with weekdays, and keep the controller equal to them | US-05, US-06, FW-02, FW-03 |
| [US-10 Schedule screens](user-stories/US-10-schedule-screens.md) | See and change schedules, and the next run | US-07, US-09 |
| [US-11 Zone names](user-stories/US-11-zone-names.md) | Call a zone "Front lawn" instead of "Zone 2" | US-07 |
| [US-12 Add a controller](user-stories/US-12-add-controller.md) | Connect a controller to the Wi-Fi and the account with the phone | US-06, US-07 |
| [US-13 Main menu and Home](user-stories/US-13-main-menu.md) | A menu on every page, the next runs and the last seven days | US-08, US-10, US-11, US-12 |
| [US-14 Locations](user-stories/US-14-locations.md) | Say where a controller is, so that schedules run by the clock there | US-09, US-12, US-13 |
| [US-15 Several controllers](user-stories/US-15-several-controllers.md) | 🟣 Choose between the controllers of an account | US-14 |

### Foundation

| Story | Summary | Depends on |
| --- | --- | --- |
| [FND-01 Backend foundation](user-stories/FND-01-backend-foundation.md) | Local environment, migrations, faults in the skeleton | Nothing |
| [FND-02 Mobile and web foundation](user-stories/FND-02-client-foundation.md) | Both apps running, with one shared package | Nothing |
| [FND-03 Checks and images](user-stories/FND-03-builds-and-images.md) | GitHub checks, public Docker images, releases | FND-01 |
| [FND-04 Helm and development](user-stories/FND-04-helm-and-development.md) | Helm chart, development environment, Brevo | FND-03 |
| [FND-05 Production](user-stories/FND-05-production.md) | `valvos.dev` open to the internet, backups, alerts | FND-04 |
| [FND-06 Self-hosting](user-stories/FND-06-self-hosting.md) | Own instance with Docker Compose | FND-03, US-01 |

Start with FND-01 and FND-02. US-01 can follow as soon as both are done, without waiting for a cluster.

## Findings

[Firmware findings, December 2026](findings/firmware-2026-12.md): four problems found while reading the firmware. Fix these before
the next watering season.

## Adding a story

1. Copy [the template](user-stories/_template.md) to `user-stories/US-NN-short-name.md`, or `FND-NN-…` for foundation work.
2. If it changes a topic, an endpoint or a table, change the architecture document in the same commit.
3. Add it to the table above, then create the work item in Plane and write its key into the story's **Plane** line.

Progress is tracked in Plane. These files hold the definition; their checklists are not ticked here.
