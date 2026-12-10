const { withAndroidManifest } = require("@expo/config-plugins");

/** Let the Android app see JazzCash so Pay can open it. */
function withWalletQueries(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    const queries = manifest.queries || [];
    queries.push({
      package: [{ $: { "android:name": "com.techlogix.mobilinkcustomer" } }],
      intent: [
        {
          action: [{ $: { "android:name": "android.intent.action.VIEW" } }],
          data: [{ $: { "android:scheme": "jazzcash" } }],
        },
      ],
    });
    manifest.queries = queries;
    return config;
  });
}

module.exports = withWalletQueries;
