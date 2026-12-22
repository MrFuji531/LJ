# Calendar deployment

- The live 0011 migration gates calendar access by server time. James has preview access. Lee needs enabled=true and 2026-12-24 13:00 UTC (midnight Melbourne). The frontend checks on startup, foreground and every 15 seconds.
- Apply 0012 once to Positions. It uses the same public anon JWT as the app for gateway routing and a separate randomly generated private worker credential. Never replace the anon JWT with a privileged key. The cron task runs every minute and sends requests only when a destination is connected.
- Deploy calendar-google-callback with JWT verification enabled. Google returns to https://mrfuji531.github.io/LJ/ and the signed-in app exchanges the code through the function. The Google client ID and secret are in Supabase Edge Function secrets. No connection tokens belong in the client.
- Test Google sign-in with James. Choose a private writable destination and optionally display other calendars. Validate creation, edits, cancellation and removal in a test calendar. Check the Google audience before release. Testing mode restricts sign-in to listed users.
- Each account chooses its own source calendars and one destination. Phone-only, iCloud and Outlook accounts do not connect through Google. External events are read on demand and edited at source. App events sync out from LJ. Disconnect leaves copies in place and removes mappings, so reconnecting can create extra copies.
- Run npm run test:calendar and npm run build:pages. Check the live release row, deployment, scheduled job and signed-in profiles separately. Never notify Lee before the reveal.

## Additional providers

Migration 0013 adds provider selection and Outlook copy IDs. Keep LJ_CALENDAR_KEY stable. Replacing this server secret makes saved encrypted credentials unreadable. Each profile can connect one provider. Apple uses a revocable app-specific password for CalDAV. Microsoft requires OUTLOOK_CLIENT_ID and OUTLOOK_CLIENT_SECRET from a web application registration accepting personal and organisational accounts with the same Pages redirect as Google, delegated Calendars.ReadWrite and offline_access. Outlook repeats use individual occurrences across a rolling 13 months.

Run deno test --no-lock --node-modules-dir=none --allow-env=LJ_CALENDAR_KEY tests/calendar-providers.deno.mjs with a clean test environment. Provider tests use simulated responses. Real account authorisation, syncing and Google audience verification remain separate checks.
