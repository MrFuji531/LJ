# LJ Calendar and LJ Today

James has early access. The database release check and widget service require enabled=true and 2026-12-24 13:00 UTC for Lee. The app waits for the initial access check and rechecks every 15 seconds and on foreground.

The web app only reads and edits LJ events. The earlier calendar provider setup is retired. The legacy callback no longer imports events. Do not enable provider sync for the widget.

Apply migration 0014 and deploy lj-today with JWT verification and its deno.json import map. The web app uses an authenticated session for pairing and revocation. The companions use the project's public gateway key plus a separate revocable widget key. Never put a service role key in the apps. Each profile can pair one key at a time.

Run npm run test:calendar and npm run build:pages. Test the feed with deno test --config supabase/functions/lj-today/deno.json --no-lock --node-modules-dir=none --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY tests/today.deno.mjs.

Build Android with bash widgets/android/build.sh using SDK 35 and a JDK. Copy the signed installer to public/LJ-Today.apk. Keep the signing key private and stable for upgrades.
Open widgets/ios/LJToday.xcodeproj in Xcode. Set the signing team on both targets and register the shared App Group in Shared.entitlements before distribution. The simulator build requires no paid account. The installable iPhone build needs provisioning.

The week action returns Monday through Sunday, up to three entries per day and the full daily counts. On Sunday the service preloads next week until 20:30 Melbourne time. WidgetKit queues a timeline entry and Android schedules an inexact alarm. Background power limits may delay the visible change. Existing daily clients can still use the today action.

For iPhone use Settings → LJ Today widget to copy the LJ Week code into a new Scriptable script. The standalone iphone-widget.html page offers the same copy action. Neither route requires importing a file. The downloadable file contains only the public gateway key. Pair inside Scriptable, never in a URL. Rebuild the import with node widgets/scriptable/package.mjs after changing widgets/scriptable/LJ.js and run node --test tests/scriptable.test.mjs. The Scriptable tests simulate the host APIs. iOS schedules refreshes and may delay the Sunday switch.

The startup gate checks the server at launch, on foreground, on network recovery and at the scheduled release, with polling as a fallback. A failed check keeps the current tab or offers a retry at launch.

The signed Open LJ shortcut opens webapp://mrfuji531.github.io/LJ/ via Apple's Open URLs action, then finishes with Nothing. Do not nest the https scheme since iOS may then open a different web app. The URL scheme is undocumented. Test after iOS upgrades with LJ installed from Safari as a web app. Keep the shortcut name Open LJ. The card opens shortcuts://run-shortcut?name=Open%20LJ. Each row runs the paired script with an ISO date. It submits selectDay to lj-today before opening the same shortcut. Migration 0015 lets the signed-in standalone app consume the date once within 90 seconds. No session or key travels in the URL. Android retains date-specific links.

For Android 2.2 use Gradle 8.11.1 and SDK 35. Fetch the public client configuration with firebase apps:sdkconfig ANDROID 1:432679687481:android:47edbc5d3ca5588fe1c4e8 --project lj-calendar --out widgets/android/firebase.local. Keep the APK signing key stable. Migration 0016 requires pg_net and lj_cal_worker from 0012. Set LJ_FCM_KEY only on the server (base64 of the PEM for lj-widget-sender). The Android client registers a device token during its weekly fetch. Successful calendar transactions queue a refresh via pg_net. The receiver fetches new data using WorkManager. Normal priority delivery can be delayed during sleep. Both Android and supported Scriptable builds include an in-widget refresh control.
