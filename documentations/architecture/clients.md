# Mobile and web architecture

Legend: 🟢 exists today · 🟣 new, to be built. The two apps and the shared package exist 🟢, with the start,
sign-up, confirm-email, sign-in, forgot-password, dashboard and account screens. The dashboard shows and switches the first
controller of the account 🟢. The other screens are 🟣.

## Stack

| | Mobile | Web |
| --- | --- | --- |
| Framework | Expo, React Native, TypeScript | React, Vite, TypeScript |
| Navigation | Expo Router | React Router |
| Server data | TanStack Query | TanStack Query |
| Live updates | `expo/fetch`, because React Native's own `fetch` can't read a stream | `fetch`, because the browser's `EventSource` can't send the access token as a header |
| Refresh token kept in | `expo-secure-store` | `HttpOnly` cookie, invisible to scripts |
| Access token kept in | Memory | Memory |
| Tests | Jest, Testing Library | Vitest, Testing Library |

## Folders

```
mobile/                 Expo app
web/                    Vite app
packages/client/        shared TypeScript, no UI
├── api/                typed calls and error codes
├── i18n/               all visible text
├── theme/              colours, spacing, type sizes
├── validation/         email, password and code rules
├── session/            sign-in state, token refresh
├── forgotPassword/     what the three reset steps share
├── signIn/             what the sign-in screen does
├── signUp/             what the sign-up and code screens do
├── realtime/           stream events, reconnect rules
└── dashboard/          DashboardSource, its API and demo versions, what the dashboard does
```

npm workspaces tie them together. **Screens are not shared**: a phone and a desktop need different layouts. Rules, types and calls
are shared, so the two apps can't disagree about them.

## Screens

| Screen | Mobile | Web | Story |
| --- | --- | --- | --- |
| Sign up, confirm email | Yes | Yes | US-01 |
| Sign in | Yes | Yes | US-02 |
| Forgot password | Yes | Yes | US-03 |
| Home (dashboard) | Yes | Yes | US-04, US-07, US-13 |
| Garden: the controller and the locations | Yes | Yes | US-13, US-14 |
| Location, move the controller | Yes | Yes | US-14 |
| Profile, sign out | Yes | Yes | US-02, US-13 |
| Set up a controller over Bluetooth | Yes | Points to the phone app | US-12 |
| Schedules | Yes | Yes | US-10 |
| Zone names | Yes | Yes | US-11 |
| Management functions | No | Yes | Later, to be specified |

## Main menu

Every page for signed-in users has the menu below it: Home, Garden, Schedule, Profile. A new page belongs to one of these four.

- Mobile: `app/(signed-in)/_layout.tsx` holds the four tabs, and `components/MainMenu.tsx` draws the menu. Each tab keeps its own history.
  Screens above it use `ABOVE_MENU`, because the menu already stays clear of the phone's lower edge.
- Web: `components/MenuLayout.tsx`. Something else that sticks to the bottom sits at `var(--menu-height)`.

## Bar at the top

`TopBar` is on every signed-in screen, with the logo, the screen's name as its heading, and how many of the account's controllers are online. On
the phone, `MenuScreen` and `FormScreen` draw it from their `title`. `describeControllers` in the shared package decides text and dot:

| Dot | Meaning | Text |
| --- | --- | --- |
| Green | All are online | "2/2 online" |
| Yellow | At least one is offline | "1/2 online" |
| Red | An offline one has a coming run or a schedule that is switched on | "1/2 online · watering planned" |
| Ring | Not known: older firmware, or no connection to the server | "1 controller, not known if online", "Reconnecting…" |
| None | There is no controller, or it is still loading | "No controllers yet" |

## Look

- The logo is two leaves and a drop: `brand/*.svg`. `python3 brand/build.py` draws the app icons, the splash logo and the phone's pictures
  from it; it needs macOS and Chrome. Don't edit those files by hand.
- The brand on the screens is "valvos.dev". The apps and emails are called "Valvos": Aqua:eq8 is one
  controller, and others will follow. Write "Aqua:eq8" only for that controller.
- Colours, spacing and type sizes are in `packages/client/src/theme/tokens.ts`, for light and dark. A test checks their contrast.
- A zone's picture follows from its name (`dashboard/zoneLook.ts`): "Front lawn" gets grass, "Roses" a flower. Unknown names get a sprout.
- A state always has a picture and a word, and a zone that waters also gets a blue card.

## Session

1. Signing in returns an access token (15 minutes) and a refresh token (30 days, replaced on every use).
2. Before expiry, or on a 401, the client refreshes **once**. Requests arriving meanwhile wait for that same refresh.
3. If the refresh is refused, the client clears everything and shows sign-in, with a short explanation.
4. Signing out ends the session on the server and clears the device.

The web app sends `X-Client: web` on sign-in, verify, reset, refresh and logout. The API then sets the refresh token as an
`HttpOnly; Secure; SameSite=Strict` cookie limited to `/api/v1/auth`, and leaves it out of the body. This needs the web app and the
API on the same domain, such as `app.valvos.dev` and `api.valvos.dev`.

The API accepts browsers only from the address in `AQUA_PUBLIC_APP_URL`.

The web app reads the API address from `/config.json` when it starts, not when it is built, so self-hosters can use the published image. The mobile app
uses `api.valvos.dev`; choosing another server is open question O8 in [System architecture](system-architecture.md#open-questions).

All of this is in `packages/client/src/session/manager.ts`. Signed-in calls go through its `request`.

If the server can't be reached at the start, the app says so and offers "Try again"; nobody is signed out for that. Signing out needs
the server too, otherwise the session would live on there.

The web app remembers in `localStorage` only that a session exists, so a first-time visitor doesn't wait for a refresh. On the phone
the refresh token is kept from other devices' backups.

An unfinished sign-up survives a reload on the web, in `sessionStorage` for that tab. On mobile it lives in memory: if the phone closes
the app before the code is entered, the user signs up again. The access token is never stored.

A password reset is kept in memory only, for as long as one of its three steps is open. A reload starts it again.

## Setting up a controller

`useControllerSetup` in `packages/client/src/setup/` holds the steps. It talks to a `ControllerFinder`: `mobile/src/bluetoothFinder.ts` for
real controllers, or the pretend ones of the demo. The Bluetooth part is Espressif's own library for each phone, wrapped by
`@orbital-systems/react-native-esp-idf-provisioning`. It isn't in Expo Go, so real setup needs a
[development build](../../mobile/README.md#bluetooth).

It begins with the controller's name and location, unless both are known. A new location is saved only once the PIN is proved.

**The Wi-Fi name and password exist only in the state of that hook**, and go only to the controller. Don't store, log or send them, don't
put them in an address or an error, and never switch on the library's logs: on iOS they contain both. `mobile/src/setup.test.tsx` checks
storage, network and console.

## Live data

`createLiveUpdates` in `packages/client/src/realtime/liveUpdates.ts` does this for both apps, through the session manager's `open`.

- Start it when signed in and in the foreground. Stop it in the background. After a sign-out it needs a new start.
- Each connection starts with a `snapshot`, which replaces what the client holds. There is no gap to repair.
- Nothing for 60 s means the stream is dead. Reconnect after 1, 2, 4 … up to 30 s, with some randomness.
- The server ends each stream after 10 minutes. The next one opens at once, and nothing is shown as old.
- While disconnected, show the last known state **as old**: marked "last known", without the time left, and with the time of the last
  update.

The dashboard uses it through `createApiSource` in `packages/client/src/dashboard/apiSource.ts`. The result of a command comes over the
stream; the source also asks for it every 2 seconds, so that a lost stream doesn't leave a tap without an answer.

`GardenProvider` holds that source for all signed-in screens and listens to it itself, so going from one to another keeps the connection.

What the firmware doesn't report, the dashboard doesn't claim: whether a controller with older firmware is online, the state of the master valve, and
whether a button or a schedule opened a zone. The next runs are shown only once the controller has confirmed all four schedules.

## Schedules

The rules are in `packages/client/src/schedules`: the form with its checks, the text for days and times, and which schedule is skipped
when two overlap. The API checks the same limits again. A schedule shows "Waiting for the controller" until the controller has
confirmed it, and after 2 minutes a hint that the controller may be off.

Times are the location's, never converted to the phone's. The Schedule page names the location and its time zone, and Home does when the
phone's clock differs. `packages/client/src/locations` holds the forms and the time zone search.

Development builds can switch the dashboard to demo data. That is the only place where it is used.

## Controlling a valve

The usual "show success at once" trick is wrong here: a screen that says "off" while water runs is a flood.

- A tap shows **starting** or **stopping** until the device answers.
- Only a device message sets **on** or **off**.
- Starting always has a duration. The default is 10 minutes.
- **Stop all** is always visible and asks for no confirmation. It is sent even if every zone looks off, because what we show may be old.
- If the device is offline, controls are disabled and say why.
- While live updates are down, nothing can be started, but stopping can still be tried.

## Every screen

- Loading, empty, error and offline states are designed, not left over.
- State is never shown by colour alone.
- Touch targets are at least 44 pt. The web app works from 375 px up, and fully by keyboard.
- Text lives in translation files from the first screen.
