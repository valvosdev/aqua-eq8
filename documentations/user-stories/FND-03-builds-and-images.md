# FND-03: Automatic checks and public images

> **Plane:** VLS-11 · priority: high · labels: foundation, area/infra

**As a** maintainer of an open source project, **I want** every change checked and every version published automatically, **so that** I can
trust contributions and anyone can download a ready image.

## Scope

In:

- Checks on every pull request.
- Images for the API and the web app, for Intel/AMD and ARM.
- Versioned releases on GitHub.

Out:

- Deploying to a cluster (FND-04, FND-05).
- Mobile store builds and firmware releases.

## Acceptance criteria

1. **Checks.** Given a pull request, then format, vet, tests, type checks and image builds run, and a failure blocks merging. Only the
   parts that changed are checked.
2. **Outside contributors.** Given a pull request from a fork, then the checks run without access to any secret and publish nothing.
3. **Development image.** Given a merge to `development`, then images tagged with the commit are published within 15 minutes.
4. **Release.** Given a tag such as `v1.2.0`, then images with that version and a GitHub release with notes are published.
5. **Anyone can download.** Then `docker pull` works without signing in, on an Intel/AMD machine and on a Raspberry Pi.
6. **Safe images.** Then they don't run as root, contain no secrets, certificates or `.env` files, and are scanned. A serious
   vulnerability with a known fix fails the build.
7. **No leaked secrets.** Given a commit that contains a key or token, then the check fails.

## Tasks

- [ ] `deployment/docker/api.Dockerfile`: API and migration programs on a minimal base
- [ ] `deployment/docker/web.Dockerfile`: static files, with `/config.json` written at start from settings
- [ ] `.dockerignore` that leaves out `certs`, `.env` files, firmware and hardware
- [ ] Pull request workflow, split by API, clients and deployment files
- [ ] Publish workflow for `ghcr.io/valvosdev/aqua-eq8-api` and `-web`, both architectures
- [ ] Release workflow with notes made from commit messages
- [ ] Image and secret scanning; scan the existing git history once
- [ ] Protect `main` and `development`; pin third-party actions to a commit

## Depends on

- FND-01 for the API. FND-02 for the web image, which can be added afterwards.
