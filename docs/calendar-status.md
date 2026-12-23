# LJ Calendar and LJ Today

James has early access. The database release check and widget service require enabled=true and 2026-12-24 13:00 UTC for Lee. The app waits for the initial access check and rechecks every 15 seconds and on foreground.

The web app only reads and edits LJ events. The earlier calendar provider setup is retired. The legacy callback no longer imports events. Do not enable provider sync for the widget.

Apply migration 0014 and deploy lj-today with JWT verification and its deno.json import map. The web app uses an authenticated session for pairing and revocation. The companions use the project's public gateway key plus a separate revocable widget key. Never put a service role key in the apps. Each profile can pair one key at a time.

Run npm run test:calendar and npm run build:pages. Test the feed with deno test --config supabase/functions/lj-today/deno.json --no-lock --node-modules-dir=none --allow-env=SUPABASE_URL,SUPABASE_SERVICE_ROLE_KEY tests/today.deno.mjs.

Build Android with bash widgets/android/build.sh using SDK 35 and a JDK. Copy the signed installer to public/LJ-Today.apk. Keep the signing key private and stable for upgrades.
Open widgets/ios/LJToday.xcodeproj in Xcode. Set the signing team on both targets and register the shared App Group in Shared.entitlements before distribution. The simulator build requires no paid account. The installable iPhone build needs provisioning.

The week action returns Monday through Sunday, up to three entries per day and the full daily counts. On Sunday the service preloads next week until 20:30 Melbourne time. WidgetKit queues a timeline entry and Android schedules an inexact alarm. Background power limits may delay the visible change. Existing daily clients can still use the today action.
