// Signs Android release builds with your own upload key instead of the public React Native debug key.
// Anyone can sign an APK with the debug key, so an APK signed with it can be "updated" by someone else's APK,
// which then gets this app's data (API key, tokens). The key is read from environment variables at build time:
//
//   TRYCHAT_KEYSTORE_FILE      path to the .jks / .keystore file
//   TRYCHAT_KEYSTORE_PASSWORD  its password
//   TRYCHAT_KEY_ALIAS          the key's alias
//   TRYCHAT_KEY_PASSWORD       the key's password (often the same as the keystore's)
//
// Without TRYCHAT_KEYSTORE_FILE the release build falls back to the debug key (fine for local testing only).
// The CI workflow (.github/workflows/android-apk.yml) sets these from repository secrets.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// trychat: release signing';

const RELEASE_CONFIG = `
        release { ${MARK}
            if (System.getenv('TRYCHAT_KEYSTORE_FILE')) {
                storeFile file(System.getenv('TRYCHAT_KEYSTORE_FILE'))
                storePassword System.getenv('TRYCHAT_KEYSTORE_PASSWORD')
                keyAlias System.getenv('TRYCHAT_KEY_ALIAS')
                keyPassword System.getenv('TRYCHAT_KEY_PASSWORD')
            }
        }`;

const RELEASE_SIGNING = "signingConfig System.getenv('TRYCHAT_KEYSTORE_FILE') ? signingConfigs.release : signingConfigs.debug";

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARK)) return cfg;

    const configs = /signingConfigs\s*\{/.exec(gradle);
    // The release build type's own `signingConfig signingConfigs.debug` line.
    const releaseType = /(buildTypes\s*\{[\s\S]*?\brelease\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/.exec(gradle);
    if (!configs || !releaseType) {
      throw new Error('withReleaseSigning: app/build.gradle no longer has the expected signingConfigs / buildTypes.release blocks. Update plugins/withReleaseSigning.js.');
    }
    gradle = gradle.replace(releaseType[0], releaseType[1] + RELEASE_SIGNING);
    gradle = gradle.replace(configs[0], configs[0] + RELEASE_CONFIG);
    cfg.modResults.contents = gradle;
    return cfg;
  });
};
