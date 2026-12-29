const { defineConfig } = require("eslint/config");
const expo = require("eslint-config-expo/flat");
const a11y = require("eslint-plugin-jsx-a11y");

module.exports = defineConfig([
  { ignores: ["**/dist/", "**/.expo/", "**/coverage/", "mobile/ios/", "mobile/android/", "firmware/", "api/", "hardware/", ".claude/"] },
  expo,
  { files: ["**/*.config.js"], languageOptions: { globals: { require: "readonly", module: "writable", __dirname: "readonly" } } },
  { rules: { "import/no-unresolved": ["error", { ignore: ["^virtual:"] }] } },
  // Visible text belongs in packages/client/src/i18n.
  { files: ["{mobile,web}/src/**/*.tsx"], ignores: ["**/*.test.tsx"], rules: { "react/jsx-no-literals": "error" } },
  { files: ["web/src/**/*.tsx"], ...a11y.flatConfigs.recommended },
]);
