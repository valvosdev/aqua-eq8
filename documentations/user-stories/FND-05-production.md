# FND-05: Production on valvos.dev

> **Plane:** VLS-13 · priority: medium · labels: foundation, area/infra

**As a** user of the hosted service, **I want** it to be reachable from anywhere, watched and backed up, **so that** I can rely on it for
my garden.

## Scope

In:

- `app.valvos.dev`, `api.valvos.dev` and `mqtt.valvos.dev`, open to the internet.
- A public entry for ports 443 and 8883.
- Backups, monitoring, and a tested way to restore.

Out:

- Paying customers. The list in `architecture/deployment.md` comes first.
- The website on `valvos.dev`.

## Acceptance criteria

1. **Reachable.** Given a phone on mobile data, then the app and API open over HTTPS without a warning.
2. **Address hidden.** Then public DNS records show only the public entry.
3. **Nothing else open.** Then a scan from outside shows only ports 443 and 8883.
4. **Still encrypted.** Then the public entry passes encrypted traffic through and holds no certificate or key for it.
5. **Real client address.** Then the API sees the visitor's own address, not the entry server's, so limits per address work. A client
   can't fake it.
6. **Device connects.** Given a test board on another internet connection, when it connects to `mqtt.valvos.dev`, then it works with a
   valid certificate and is refused without one.
7. **Restart.** Given one API replica stops, then the app keeps working. Given the entry server restarts, then devices are back within
   2 minutes.
8. **Backup.** Then the database is copied off the cluster every day. A restore into an empty namespace was done once, timed and
   written down.
9. **Alerts.** Given the API, the broker or the entry server is down for 5 minutes, or a certificate expires within 21 days, then I get a
   message. At least one check runs from outside our network.
10. **Deliberate releases.** Then only a version that ran in development can be installed, by its version tag.

## Tasks

- [ ] Public entry with a firewall, passing 443 and 8883 through with the visitor's address (PROXY protocol)
- [ ] Namespace `valvos-prod` with its own database, Redis, broker, secrets and certificate authority
- [ ] `values-prod.yaml`, 2 API replicas
- [ ] DNS records; certificates as in development
- [ ] Off-site backups and a restore exercise
- [ ] Dashboards and alerts for API, broker, devices online, entry server and certificates
- [ ] Limits on new MQTT connections; port 9001 closed
- [ ] Runbooks: release, roll back, restore, replace the entry server

## Security notes

- One client certificate is shared by all devices today. That must change before production opens to others.
- The key of the device certificate authority stays off the servers.

## Depends on

- FND-04.
- By hand: the public entry, and DNS records.
