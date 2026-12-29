# FND-02: Mobile and web foundation

> **Plane:** VLS-10 · priority: high · labels: foundation, area/mobile, area/web

**As a** developer, **I want** a running mobile app and web app that share one client package, **so that** each screen story starts with
the screen and not with set-up.

## Scope

In:

- npm workspaces with `mobile/`, `web/` and `packages/client/`.
- Navigation, theme, translations and tests in both apps.
- The parts of the shared package that every story needs.

Out:

- Sign-in and dashboard screens (US-01 to US-04).
- App store accounts and store builds.
- BLE.

## Acceptance criteria

1. **Mobile runs.** Given a fresh clone, when I follow the README, then the app opens on an iOS simulator and an Android emulator with a
   start screen.
2. **Web runs.** Then the web app opens on `localhost` with a start screen, and its production build is static files only.
3. **Shared once.** Given I change a validation rule in `packages/client`, then both apps use it without copying or publishing anything.
4. **API address.** Then the mobile app takes the API address from its build profile, and the web app reads it when it starts. One web
   build works for every instance.
5. **API unreachable.** Given the API is down, when either app starts, then it says so and offers "Try again".
6. **Light and dark.** Then both follow the system setting, and text has a contrast of at least 4.5 to 1.
7. **Translations.** Then all visible text comes from translation files, and a missing key fails the tests.
8. **Clean checks.** Then type check, lint and tests pass for all three packages with one command.

## Tasks

- [x] npm workspaces, shared TypeScript and lint settings, Node version file
- [x] `packages/client`: API client with typed errors, email and password rules, tests
- [x] Expo app: Expo Router, theme, translations, development, preview and production profiles
- [x] Decide the app id for iOS and Android: `dev.valvos.aqua`. It can't change after the first store release
- [x] Vite app: React Router, theme, translations, address read from `/config.json`
- [x] Shared colours, spacing and type sizes as one token file
- [x] A test in each app that opens its start screen
- [x] READMEs for both apps

## Depends on

- Nothing. Can be built beside FND-01.
