# FND-04: Helm chart and development environment

> **Plane:** VLS-12 · priority: high · labels: foundation, area/infra

**As a** developer, **I want** a development environment on Kubernetes installed with one Helm chart, **so that** I can try the apps on a
real phone before anything reaches production.

## Scope

In:

- One chart for the whole system.
- Development under names of its own, not reachable from the internet.
- Real emails from development through Brevo.

Out:

- Production (FND-05).
- Moving existing devices. They stay on their current broker.
- Automatic deployment; it is one command by hand at first.

## Acceptance criteria

1. **One command.** Given an empty namespace, the needed secrets and a values file, when I run `helm upgrade --install`, then API, web app
   and broker are running and `/ready` answers `200`.
2. **Migrations first.** Given a new version with a migration, when I upgrade, then the migration runs before the new API starts. If it
   fails, the old version keeps running.
3. **Trusted certificate.** When I open the development web app on a phone inside the private network, then there is no warning. The
   certificate renews by itself.
4. **Not public.** From the internet, neither development address answers.
5. **Email arrives.** When the API sends a test email from development, then it reaches a Gmail and an Outlook inbox, not spam, and passes
   SPF or DKIM, and DMARC.
6. **Separate.** Then development has its own database, database user, Redis, broker, secrets and device certificate authority. A test
   shows that a development certificate is refused by the existing broker.
7. **Nothing of ours in the defaults.** Then `values.yaml` contains no valvos.dev address and no secret, and the chart refuses to install
   when a required secret isn't named.
8. **Way back.** When I run `helm rollback`, then the previous version runs again. Migrations must therefore work with the version before.

## Tasks

- [ ] Chart `deployment/helm/aqua-eq8`: API, web app, ingress, migration job, Mosquitto, optional simple PostgreSQL and Redis
- [ ] Health checks, resource limits, network rules, non-root settings
- [ ] `values.yaml` for anyone, `values-dev.yaml` for us; `helm lint` and a template test in the pull request checks
- [ ] Namespace `valvos-dev` with its database, broker and certificate authority
- [ ] Certificates: an issuer with the DNS check, as in `architecture/deployment.md`
- [ ] Brevo: account, authenticated domain, API key as a Kubernetes Secret
- [ ] Runbook: install, upgrade, roll back, change a secret

## Depends on

- FND-03 for images.
- By hand: DNS records and the Brevo account.
