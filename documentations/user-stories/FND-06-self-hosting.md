# FND-06: Self-hosting with Docker Compose

> **Plane:** VLS-14 · priority: medium · labels: foundation, area/infra, area/api

**As a** person who prefers to run things at home, **I want** to install my own instance on a small computer by following one page, **so
that** my garden doesn't depend on anyone's cloud.

## Scope

In:

- Installing, updating, backing up and removing an instance with Docker Compose.
- A safe first start, without shared default passwords.
- Closing sign-up after the first user.

Out:

- Access from the internet; the page explains the options but sets up nothing.
- The mobile app talking to an own server (open question O8 in `architecture/system-architecture.md`).
- Connecting a device: this follows with the device pairing story.

## Acceptance criteria

1. **Easy.** Given a Raspberry Pi 4 or a PC with Docker, when someone who hasn't seen the project follows the page, then they have a running
   instance and their own user within 30 minutes. Tested with one real person.
2. **No source needed.** Then it takes two files and no build.
3. **Own secrets.** Given the first start, then passwords, signing secrets and the device certificate authority are created for this
   instance and never replaced by a later start.
4. **First user.** Given `first_user` mode, when the first person signs up, then sign-up closes. The next person sees "Sign-up is closed
   on this server".
5. **No email server.** Given no SMTP is set up, then the first user can still confirm their account, using a code shown only in the
   server's log.
6. **Update.** Given version 1, when I change the version and start again, then migrations run and my data is still there.
7. **Backup and restore.** Then one documented command each creates a backup and restores it, including the certificate authority.
8. **Nothing calls home.** Then a fresh instance makes no connection to valvos.dev.
9. **Small.** Then it uses less than 1 GB of memory when idle.

## API

`POST /api/v1/auth/register` gains `403` with `code` `signup_closed`. A public `GET /api/v1/instance` returns `signup_open` and
`version`, so the apps can hide "Create account".

## Security notes

- Two people signing up at the same moment as "first" must give one user: decide it inside the database transaction.
- The console code is meant for the owner of the machine. Outside local development, the API refuses `console` while
  sign-up is `open`.
- Only the web app, the API and MQTT ports are published; PostgreSQL and Redis stay inside.

## Tasks

- [ ] `compose.yaml` for users, using published images; the local one from FND-01 extends it
- [ ] First-start step that creates secrets and the certificate authority
- [ ] `AQUA_SIGNUP_MODE` and `GET /instance`
- [ ] Backup and restore scripts, tested in the pull request checks
- [ ] "Host it yourself" page: needs, install, update, back up, remove, reach it from outside

## Depends on

- FND-03 for images, US-01 for registration.
