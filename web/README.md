# Aqua:eq8 web app

React and Vite. Design: [clients](../documentations/architecture/clients.md).

## Start

You need Node 22. Run these in the root folder of the repo:

```bash
npm install
npm run web        # http://localhost:5173
```

[Start the API](../api/README.md) too. It accepts browsers only from the address in `AQUA_PUBLIC_APP_URL`, which is why the port is fixed.

## Build and host

```bash
npm run build -w web
```

`web/dist/` is static files: serve them with any web server, and answer unknown paths with `index.html`. The build knows no address. Replace
`config.json` with your API's:

```json
{ "apiUrl": "https://api.example.com" }
```

Don't let browsers cache `config.json` or `index.html`. Files in `assets/` never change and can be cached for ever.

## Where things are

- `src/screens/`, `src/components/`: the screens and their building blocks.
- `src/styles.css`: styles. Colours and sizes are CSS variables made from the shared package by `tokensCss.ts`.
- `../packages/client/`: API calls, validation rules, texts and design tokens, shared with the mobile app. A change there shows at once.

Visible text goes in `packages/client/src/i18n/en.json`; the linter refuses it in a screen.

## Check

`npm test -w web` runs this app's tests. `npm run check` in the root folder checks everything; run it before a commit.
