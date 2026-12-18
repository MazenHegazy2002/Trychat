// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

// Globals of the Node.js programs that live next to the app (account server, laptop bridge, desktop main process).
const NODE_GLOBALS = {
  Buffer: 'readonly',
  process: 'readonly',
  __dirname: 'readonly',
  __filename: 'readonly',
  require: 'readonly',
  module: 'writable',
  global: 'readonly',
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", "desktop/web/*", "desktop/dist/*"],
  },
  {
    files: ["server/**/*.{js,mjs}", "bridge/**/*.{js,mjs}", "desktop/**/*.js", "plugins/**/*.js", "*.config.js"],
    languageOptions: { globals: NODE_GLOBALS },
  },
]);
