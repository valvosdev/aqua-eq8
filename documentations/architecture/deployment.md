# Deployment and hosting

Legend: 🟢 exists today · 🟣 new, to be built · 🟠 open question

## One product, two ways to run it

Code, firmware and drawings are open. Anyone can run their own instance. For people who don't want to, we run a paid one.

| | Self-hosted | Hosted by us |
| --- | --- | --- |
| Who runs it | The user | valvos.dev |
| Address | Their own | `app.valvos.dev` |
| Installed with | Docker Compose, or Helm | Helm |
| Sign-up | First user, then closed by default | Open |
| Email | Their SMTP server | Brevo |
| Billing | None | 🟣 A separate module, off by default |

**It is the same code and the same images**; only settings differ. Rules that follow from this:

- Nothing of ours is fixed in the code: no hostnames, no Brevo-only feature, no certificate.
- Every outside service has a plain alternative that works without an account somewhere.
- Billing lives in its own module. Without it, there are no limits and no payment screens.
- **An unpaid bill never stops water control on the device.** Buttons and saved schedules keep working.

| Setting | Values | Self-hosted default |
| --- | --- | --- |
| `AQUA_SIGNUP_MODE` | `open`, `first_user`, `closed` | `first_user` |
| `AQUA_MAIL_TRANSPORT` | `console`, `smtp`, `brevo` | `console` |
| `AQUA_PUBLIC_API_URL`, `AQUA_PUBLIC_APP_URL` | URLs | `http://localhost:…` |
| `AQUA_DEVICE_MQTT_URL` | The broker as controllers reach it, `mqtts://…` | Empty: the app can't add controllers |

## Email

| Transport | For | How |
| --- | --- | --- |
| `brevo` | Our hosted service | Brevo's HTTP API, with a small client of our own |
| `smtp` | Self-hosted, any provider | The `wneessen/go-mail` library (MIT) |
| `console` | Local development, and self-hosted without email | Writes the code to the server's log. Outside local development, refused while sign-up is `open` |

- **Email texts and HTML live in this repo** and are filled in by the API, not kept as templates in Brevo. Every transport then
  sends the same email.
- Report only Brevo's status and code. Its message can contain the recipient's address.
- Sending retries on 429, 5xx and network errors. Other refusals are final and raise an alert.
- Sender: `no-reply@valvos.dev`, with replies to `hello@valvos.dev`.
- Brevo's free plan sends 300 emails a day. That is enough to start. The limit is per Brevo account.

## Domains

| Host | Production | Development |
| --- | --- | --- |
| Website | `valvos.dev`, `www.valvos.dev` | None |
| Web app | `app.valvos.dev` | Its own name, not public |
| API | `api.valvos.dev` | Its own name, not public |
| MQTT, port 8883 | `mqtt.valvos.dev` | Its own name, not public |

- **`.dev` works only over HTTPS** in browsers. Local development uses `localhost`.
- **Names have one level**, so one wildcard certificate covers them.

### The way in

Phones, browsers and devices reach ports 443 and 8883 only.

- Encrypted traffic is passed through to the services, which hold the certificates.
- The visitor's address is sent along (PROXY protocol). Without that, everyone would look like one visitor and share one limit.

### Certificates

Web and API certificates come from Let's Encrypt through cert-manager. A public server can use the simple HTTP check. A server that isn't
public needs the DNS check.

The broker is different: its certificate comes from the instance's own device certificate authority.

## Environments

| | Local | Development | Production |
| --- | --- | --- | --- |
| Runs on | Docker Compose | Kubernetes, `valvos-dev` 🟣 | Kubernetes, `valvos-prod` 🟣 |
| Database, Redis, broker | Containers | Its own | Its own, with backups |
| Email | Mail catcher | Brevo, to real inboxes | Brevo |
| Devices | Simulated | Simulated, and a test board | Real gardens |
| Deployed | By you | From `development`, by hand at first | From a version tag |
| Certificate authority for devices | Generated | Its own | Its own |

Development and production share **no** database, broker, secret or certificate authority. A command sent in development can't reach a
real garden.

Existing devices stay on their current broker until they move to the new production broker.

Built in [FND-01](../user-stories/FND-01-backend-foundation.md), [FND-04](../user-stories/FND-04-helm-and-development.md) and
[FND-05](../user-stories/FND-05-production.md).

## Docker 🟣

| Image | Contents |
| --- | --- |
| `ghcr.io/valvosdev/aqua-eq8-api` | API and migration programs on a minimal base, not running as root |
| `ghcr.io/valvosdev/aqua-eq8-web` | The web app's files and a small web server. The API address is read at start, so one image fits every instance |

- Built for `amd64` and `arm64`, because self-hosters often use a Raspberry Pi.
- Published on GitHub's registry, where anyone can download them.
- Tagged with the version. Production never uses `latest`.

```
deployment/
├── docker/          Dockerfiles
├── compose/         compose.yaml, .env.example, local overrides
├── helm/aqua-eq8/   the chart
└── mqtt/            current broker setup 🟢
```

`docker compose up -d` starts the API, web app, PostgreSQL, Redis, Mosquitto and the migrations. A first-run script creates the
secrets and the certificate authority, so no instance runs with a published default.

## Helm 🟣

One chart, `deployment/helm/aqua-eq8`, installs the whole system.

| Part | In the chart |
| --- | --- |
| API, web app | Deployments, services, ingress |
| Migrations | A job that runs before each upgrade; if it fails, the upgrade stops |
| Mosquitto | Included, can be switched off |
| PostgreSQL, Redis | Connection details of existing ones; simple built-in ones for a trial |
| Secrets | Named by reference. The chart never contains a value |

- `values.yaml` suits a self-hoster and contains nothing of ours. Our settings are in `values-dev.yaml` and `values-prod.yaml`.
- Certificates come from cert-manager ([how](#certificates)). The issuer is a setting.
- The API runs with 2 replicas in production. Mosquitto runs with 1, so an upgrade disconnects devices briefly.

## Builds and releases 🟣

GitHub Actions, since the repo is on GitHub:

1. Every pull request: format, vet, tests, type checks, image build, `helm lint`.
2. Merge to `development`: images tagged with the commit.
3. Version tag on `main`: images, chart and firmware files in a GitHub release.

Pull requests from outside get no secrets. Deploying is a manual `helm upgrade` at first.

## What paid hosting needs before the first customer

- [ ] A certificate per device and broker access rules ([security](security.md#device-identity)); today every device can command every
  other
- [ ] Device setup that delivers the broker address and certificates, instead of building them into the firmware
- [ ] Remote firmware updates
- [ ] Account deletion and data export, terms, a privacy notice, and a list of companies that process data (Brevo, the hosts)
- [ ] Database backups with a tested restore
- [ ] Monitoring that tells us before customers do: API, broker, devices dropping off together
- [ ] Billing
