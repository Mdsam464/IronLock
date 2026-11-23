/**
 * Expo Config Plugin — `with-ironlock-native`
 *
 * Injects IronLock's native Android sources (Accessibility / VPN / DeviceAdmin)
 * into the prebuild output. All native files live INSIDE this plugin directory
 * so they ship with the frontend folder that EAS uploads.
 *
 * What it does at prebuild time:
 *   1. Adds required <uses-permission> blocks to AndroidManifest
 *   2. Registers <service>, <receiver>, <activity> entries
 *   3. Copies Kotlin sources from ./native/*.kt to android/app/src/main/java/com/ironlock/nativemod/
 *   4. Copies res/xml/*.xml to android/app/src/main/res/xml/
 *   5. Adds a strings.xml entry referenced by the accessibility service config
 *   6. Registers IronLockPackage in MainApplication.kt
 */

const {
  withAndroidManifest,
  withDangerousMod,
  withStringsXml,
  withMainApplication,
  withPodfile,
  AndroidConfig,
} = require("@expo/config-plugins");
const fs = require("fs");
const path = require("path");

const PERMISSIONS = [
  "android.permission.BIND_ACCESSIBILITY_SERVICE",
  "android.permission.SYSTEM_ALERT_WINDOW",
  "android.permission.FOREGROUND_SERVICE",
  "android.permission.FOREGROUND_SERVICE_SPECIAL_USE",
  "android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS",
  "android.permission.QUERY_ALL_PACKAGES",
  "android.permission.BIND_DEVICE_ADMIN",
  "android.permission.INTERNET",
  "android.permission.RECEIVE_BOOT_COMPLETED",
  "android.permission.PACKAGE_USAGE_STATS",
];

function withIronLockManifest(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults;
    const mainApp = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);

    // 1. Permissions
    manifest.manifest["uses-permission"] = manifest.manifest["uses-permission"] || [];
    for (const p of PERMISSIONS) {
      if (!manifest.manifest["uses-permission"].find((u) => u.$["android:name"] === p)) {
        manifest.manifest["uses-permission"].push({ $: { "android:name": p } });
      }
    }

    // 2. Services
    mainApp.service = mainApp.service || [];

    const alreadyHas = (name) =>
      mainApp.service.some((s) => s.$ && s.$["android:name"] === name);

    if (!alreadyHas("com.ironlock.nativemod.IronLockAccessibilityService")) {
      mainApp.service.push({
        $: {
          "android:name": "com.ironlock.nativemod.IronLockAccessibilityService",
          "android:exported": "true",
          "android:permission": "android.permission.BIND_ACCESSIBILITY_SERVICE",
        },
        "intent-filter": [{
          action: [{ $: { "android:name": "android.accessibilityservice.AccessibilityService" } }],
        }],
        "meta-data": [{
          $: {
            "android:name": "android.accessibilityservice",
            "android:resource": "@xml/accessibility_service_config",
          },
        }],
      });
    }

    if (!alreadyHas("com.ironlock.nativemod.IronLockForegroundService")) {
      mainApp.service.push({
        $: {
          "android:name": "com.ironlock.nativemod.IronLockForegroundService",
          "android:exported": "false",
          "android:foregroundServiceType": "specialUse",
        },
      });
    }

    // 3. Device admin receiver
    mainApp.receiver = mainApp.receiver || [];
    const receiverExists = mainApp.receiver.some(
      (r) => r.$ && r.$["android:name"] === "com.ironlock.nativemod.IronDeviceAdminReceiver",
    );
    if (!receiverExists) {
      mainApp.receiver.push({
        $: {
          "android:name": "com.ironlock.nativemod.IronDeviceAdminReceiver",
          "android:exported": "true",
          "android:permission": "android.permission.BIND_DEVICE_ADMIN",
        },
        "meta-data": [{
          $: { "android:name": "android.app.device_admin", "android:resource": "@xml/device_admin" },
        }],
        "intent-filter": [{
          action: [{ $: { "android:name": "android.app.action.DEVICE_ADMIN_ENABLED" } }],
        }],
      });
    }

    // 3.5 AD_ID / Advertising ID compliance — disable Firebase/Analytics
    //     Advertising ID (AAID) collection. This keeps our Play Data Safety
    //     declaration honest (we do NOT collect AD_ID).
    //   a) Remove the AD_ID permission that Play Services auto-merges
    manifest.manifest.$ = manifest.manifest.$ || {};
    if (!manifest.manifest.$["xmlns:tools"]) {
      manifest.manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }
    const adIdPerm = "com.google.android.gms.permission.AD_ID";
    if (!manifest.manifest["uses-permission"].find(
      (u) => u.$["android:name"] === adIdPerm && u.$["tools:node"] === "remove",
    )) {
      // strip any existing add of AD_ID first
      manifest.manifest["uses-permission"] = manifest.manifest["uses-permission"].filter(
        (u) => u.$["android:name"] !== adIdPerm,
      );
      manifest.manifest["uses-permission"].push({
        $: { "android:name": adIdPerm, "tools:node": "remove" },
      });
    }
    //   b) Add meta-data flags to disable AAID + ad personalization signals.
    //      Firebase Analytics's own manifest sets these to "true" — we must
    //      use tools:replace to win the manifest merger.
    mainApp["meta-data"] = mainApp["meta-data"] || [];
    const upsertMeta = (name, value, replaceValue = true) => {
      const existing = mainApp["meta-data"].find(
        (m) => m.$ && m.$["android:name"] === name,
      );
      const attrs = { "android:name": name, "android:value": value };
      if (replaceValue) attrs["tools:replace"] = "android:value";
      if (existing) {
        Object.assign(existing.$, attrs);
      } else {
        mainApp["meta-data"].push({ $: attrs });
      }
    };
    upsertMeta("google_analytics_adid_collection_enabled", "false");
    upsertMeta("google_analytics_default_allow_ad_personalization_signals", "false");
    upsertMeta("google_analytics_default_allow_ad_user_data", "false");
    // firebase_analytics_collection_deactivated defaults to false; only
    // present as an explicit signal to reviewers. No merge collision.
    upsertMeta("firebase_analytics_collection_deactivated", "false", false);

    //   c) Firebase Messaging meta-data collisions. `expo-notifications`
    //      writes default_notification_channel_id + default_notification_color
    //      but `@react-native-firebase/messaging`'s AAR ships different values.
    //      Expo's config-plugins run LIFO — we cannot guarantee expo-notifications
    //      has run before us. So write the entries ourselves with tools:replace
    //      baked in. If expo-notifications runs after us and finds one already
    //      present it typically merges/updates the value but our tools:replace
    //      attribute is preserved. Otherwise we win outright.
    const upsertMetaWithReplace = (name, attrKey, attrValue) => {
      const attrs = {
        "android:name": name,
        [attrKey]: attrValue,
        "tools:replace": attrKey,
      };
      const existing = mainApp["meta-data"].find(
        (m) => m.$ && m.$["android:name"] === name,
      );
      if (existing) {
        delete existing.$["android:value"];
        delete existing.$["android:resource"];
        Object.assign(existing.$, attrs);
      } else {
        mainApp["meta-data"].push({ $: attrs });
      }
    };
    upsertMetaWithReplace(
      "com.google.firebase.messaging.default_notification_channel_id",
      "android:value",
      "default",
    );
    upsertMetaWithReplace(
      "com.google.firebase.messaging.default_notification_color",
      "android:resource",
      "@color/notification_icon_color",
    );

    // 4. Overlay activity
    mainApp.activity = mainApp.activity || [];
    const activityExists = mainApp.activity.some(
      (a) => a.$ && a.$["android:name"] === "com.ironlock.nativemod.IronLockOverlayActivity",
    );
    if (!activityExists) {
      mainApp.activity.push({
        $: {
          "android:name": "com.ironlock.nativemod.IronLockOverlayActivity",
          "android:exported": "false",
          "android:excludeFromRecents": "true",
          "android:launchMode": "singleTask",
          "android:theme": "@android:style/Theme.Black.NoTitleBar.Fullscreen",
        },
      });
    }

    return cfg;
  });
}

function withIronLockStrings(config) {
  return withStringsXml(config, (cfg) => {
    const strings = cfg.modResults.resources.string || [];
    if (!strings.find((s) => s.$ && s.$.name === "ironlock_accessibility_description")) {
      strings.push({
        $: { name: "ironlock_accessibility_description" },
        _: "IronLock detects when blocked apps open so it can show the lock overlay during your Nuclear focus sessions.",
      });
    }
    cfg.modResults.resources.string = strings;
    return cfg;
  });
}

function withIronLockSources(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      // Native sources are colocated with the plugin so they're guaranteed to
      // be uploaded by EAS. Read from __dirname/native/ — not from outside the
      // frontend project root.
      const srcDir = path.join(__dirname, "native");
      const xmlSrcDir = path.join(srcDir, "res", "xml");

      const javaTarget = path.join(
        cfg.modRequest.platformProjectRoot,
        "app", "src", "main", "java", "com", "ironlock", "nativemod",
      );
      const resTarget = path.join(
        cfg.modRequest.platformProjectRoot,
        "app", "src", "main", "res", "xml",
      );

      fs.mkdirSync(javaTarget, { recursive: true });
      fs.mkdirSync(resTarget, { recursive: true });

      if (!fs.existsSync(srcDir)) {
        throw new Error(
          `[with-ironlock-native] Native source dir not found: ${srcDir}. ` +
          `Make sure the plugin folder shipped with the project.`,
        );
      }

      // Copy Kotlin files
      for (const file of fs.readdirSync(srcDir)) {
        if (file.endsWith(".kt")) {
          fs.copyFileSync(path.join(srcDir, file), path.join(javaTarget, file));
        }
      }

      // Copy res/xml files (required: accessibility_service_config.xml, device_admin.xml)
      if (fs.existsSync(xmlSrcDir)) {
        for (const f of fs.readdirSync(xmlSrcDir)) {
          if (f.endsWith(".xml")) {
            fs.copyFileSync(path.join(xmlSrcDir, f), path.join(resTarget, f));
          }
        }
      } else {
        throw new Error(
          `[with-ironlock-native] XML resource dir not found: ${xmlSrcDir}. ` +
          `Expected accessibility_service_config.xml and device_admin.xml.`,
        );
      }

      return cfg;
    },
  ]);
}

function withIronLockMainApplication(config) {
  return withMainApplication(config, (cfg) => {
    let src = cfg.modResults.contents;

    // 1. Add import for our package (idempotent)
    if (!src.includes("import com.ironlock.nativemod.IronLockPackage")) {
      src = src.replace(
        /(package [^\n]+\n)/,
        `$1\nimport com.ironlock.nativemod.IronLockPackage\n`,
      );
    }

    // 2. Register IronLockPackage in getPackages() — handle ALL known Expo
    //    SDK 50/51/52/53/54 MainApplication.kt patterns. If we silently fail
    //    to register, NativeModules.IronLockNative is undefined at runtime
    //    and the entire app is a no-op. So we try multiple patterns and
    //    throw a loud error if none match.
    if (!src.includes("IronLockPackage()")) {
      const before = src;

      // Pattern A: Older Expo template (SDK 50–52)
      //   val packages = PackageList(this).packages
      //   // ...comment...
      //   packages          <-- bare reference, last line of getPackages()
      src = src.replace(
        /(val\s+packages\s*=\s*PackageList\(this\)\.packages)/,
        `$1\n      packages.add(IronLockPackage())`,
      );

      // Pattern B: Newer Expo template (SDK 53+)
      //   override fun getPackages(): List<ReactPackage> =
      //     PackageList(this).packages.apply {
      //       // add(MyReactNativePackage())
      //     }
      if (src === before) {
        src = src.replace(
          /(PackageList\(this\)\.packages\.apply\s*\{)/,
          `$1\n        add(IronLockPackage())`,
        );
      }

      // Pattern C: Java/Kotlin variants where a `return packages` is used
      //   List<ReactPackage> packages = new PackageList(this).getPackages();
      //   ...
      //   return packages;
      if (src === before) {
        src = src.replace(
          /(new\s+PackageList\(this\)\.getPackages\(\))/,
          `$1; packages.add(new IronLockPackage())`,
        );
      }

      if (src === before) {
        throw new Error(
          "[with-ironlock-native] Could not register IronLockPackage in MainApplication. " +
          "None of the known Expo template patterns matched. Add `packages.add(IronLockPackage())` " +
          "manually inside getPackages()."
        );
      }
    }

    cfg.modResults.contents = src;
    return cfg;
  });
}

module.exports = function withIronLockNative(config) {
  config = withIronLockManifest(config);
  config = withIronLockStrings(config);
  config = withIronLockMainApplication(config);
  config = withIronLockSources(config);
  config = withIronLockManifestPostPatch(config);
  config = withIronLockIosStaticFramework(config);
  return config;
};

/**
 * iOS: the project builds with static frameworks (required by
 * @react-native-firebase/* on iOS — see expo-build-properties useFrameworks:
 * "static"). Without extra config this fails Xcode archive with cascading
 * module errors inside RNFirebase, e.g.
 *   "declaration of 'RCTPromiseRejectBlock' must be imported from module
 *    'RNFBApp.RNFBAppModule' before it is required"
 * and missing RCT_EXPORT_MODULE / RCT_EXPORT_METHOD / RCT_EXTERN.
 *
 * The canonical fix (react-native-firebase docs + PR invertase#9024) is to
 * set the global `$RNFirebaseAsStaticFramework = true` at the TOP of the
 * Podfile. This makes every RNFB pod build as a static framework with a
 * proper module map, so React-Core symbols resolve as module imports.
 *
 * We DELIBERATELY do NOT inject
 *   CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES = YES
 * anymore. That flag only hides the producer-side modularity problem and
 * leads to the deeper RNFBMessaging compile failures observed previously.
 */
function withIronLockIosStaticFramework(config) {
  return withPodfile(config, (cfg) => {
    let contents = cfg.modResults.contents;
    const DECL = "$RNFirebaseAsStaticFramework = true";

    // Remove any stale CLANG non-modular workaround we injected earlier so we
    // don't keep two conflicting strategies in the same Podfile.
    contents = contents.replace(
      /\n\s*installer\.pods_project\.targets\.each do \|__ironlock_t\|[\s\S]*?__ironlock_t\.build_configurations\.each do \|__ironlock_c\|[\s\S]*?end\n\s*end\n/,
      "\n",
    );

    if (!contents.includes(DECL)) {
      // Inject the global as the very first line of the Podfile so it is
      // defined before `use_frameworks!` and the target block evaluate.
      contents = `${DECL}\n${contents}`;
    }

    cfg.modResults.contents = contents;
    return cfg;
  });
}

/**
 * Belt-and-suspenders: after ALL withAndroidManifest mods (including
 * expo-notifications) have already serialized to android/app/src/main/AndroidManifest.xml,
 * open the file and text-patch it to guarantee:
 *   1. xmlns:tools namespace on <manifest>
 *   2. tools:replace on the two Firebase Messaging meta-data entries
 *      that collide with @react-native-firebase/messaging's AAR.
 *
 * This runs as a withDangerousMod which fires after the manifest-writer,
 * so no matter which plugin (us or expo-notifications) wrote the entry
 * last, we always end up with the correct tools:replace attribute.
 */
function withIronLockManifestPostPatch(config) {
  return withDangerousMod(config, [
    "android",
    (cfg) => {
      const manifestPath = path.join(
        cfg.modRequest.platformProjectRoot,
        "app", "src", "main", "AndroidManifest.xml",
      );
      if (!fs.existsSync(manifestPath)) return cfg;

      let xml = fs.readFileSync(manifestPath, "utf8");

      // 1) Ensure xmlns:tools declared on <manifest ...>
      if (!/xmlns:tools=/.test(xml)) {
        xml = xml.replace(
          /<manifest\s/,
          '<manifest xmlns:tools="http://schemas.android.com/tools" ',
        );
      }

      // 2) For each colliding Firebase Messaging meta-data, add
      //    tools:replace on the correct attribute if missing.
      const patches = [
        {
          name: "com.google.firebase.messaging.default_notification_channel_id",
          attr: "android:value",
        },
        {
          name: "com.google.firebase.messaging.default_notification_color",
          attr: "android:resource",
        },
      ];
      for (const { name, attr } of patches) {
        // Match a <meta-data ...android:name="NAME".../> tag.
        // Use non-greedy [^>]*? so we don't accidentally swallow the "/" of "/>".
        const re = new RegExp(
          `(<meta-data\\b[^>]*?android:name="${name.replace(/\./g, "\\.")}"[^>]*?)(\\s*/?>)`,
          "g",
        );
        xml = xml.replace(re, (_m, open, close) => {
          if (/tools:replace=/.test(open)) return open + close; // already patched
          return open + ` tools:replace="${attr}"` + close;
        });
      }

      fs.writeFileSync(manifestPath, xml, "utf8");
      return cfg;
    },
  ]);
}
