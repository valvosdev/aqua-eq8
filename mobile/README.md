# Aqua:eq8 mobile app

Expo SDK 58, for iOS and Android. Design: [clients](../documentations/architecture/clients.md).

## Start

You need Node 22, and Xcode or Android Studio for a simulator. Run these in the root folder of the repo:

```bash
npm install
npm run mobile     # then press i for iOS or a for Android
```

The app opens in Expo Go. It looks for the API on the computer that serves it, port 4020, so [start the API](../api/README.md) too. A phone
on the same network works as well.

## Bluetooth

Setting up a real controller needs a library that Expo Go doesn't contain, so build the app itself. A simulator has no Bluetooth: use a
phone, connected by cable.

```bash
npx expo run:ios --device       # in mobile/; needs an Apple account in Xcode for signing
npx expo run:android --device
```

This creates `ios/` and `android/`, which git ignores. It also changes `ios` and `android` under `scripts` in `package.json`: leave that out
of a commit. Without Bluetooth, choose "No controller" on the dashboard of a development build and set up a pretend one, with the PIN
12345678.

The API must know the address of the broker as controllers reach it: `AQUA_DEVICE_MQTT_URL`.

## Profiles

| Profile | App id | API |
| --- | --- | --- |
| `development` | `dev.valvos.aqua.dev` | The computer that serves the app, or `EXPO_PUBLIC_API_URL` |
| `preview` | `dev.valvos.aqua.preview` | `https://api-dev.valvos.dev` |
| `production` | `dev.valvos.aqua` | `https://api.valvos.dev` |

They are set in [`eas.json`](eas.json) and [`app.config.ts`](app.config.ts), and can be installed side by side.

## Where things are

- `src/app/`: screens. The file name is the route.
- `src/components/`, `src/theme/`: building blocks. Colours and sizes come from the shared package.
- `../packages/client/`: API calls, validation rules, texts and design tokens, shared with the web app. A change there shows at once.

Visible text goes in `packages/client/src/i18n/en.json`; the linter refuses it in a screen.

## Check

`npm test -w mobile` runs this app's tests. `npm run check` in the root folder checks everything; run it before a commit.
