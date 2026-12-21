# Calendar implementation status

This is a development checkpoint, not a completed or deployed calendar integration.

## Implemented

- Month view, Monday-first grid, creator dots, agenda, Lee orange / James purple.
- Navigation from December 2026 onward, Today shortcut, no page subtitles.
- Add/edit/delete, all-day and timed events, optional location.
- Daily, weekdays, weekly, fortnightly, monthly and yearly repeats; count/until/never.
- Floating Melbourne wall times, DST conversion, date validation, exclusive all-day end.
- Exceptions for changed/cancelled occurrences, including moving across month boundaries.
- Whole-series updates explicitly warn that past and future instances and overrides change.
- Migration 0011: restricted reads, RPC-only writes, server-assigned creator, version conflict detection, safe retry on creation, atomic exception/series writes.
- Server-controlled release and authenticated James-only preview. Release time: 2026-12-24T13:00:00Z = 25 December midnight Melbourne.
- Calendar navigation and Settings entry only after the access RPC allows the authenticated user. Post-release landing selected on app load. A failed access check hides the feature.
- Dev-only preview at `npm run dev` → `/?calendar-preview`; no backend requests, no persistence, sample events. Excluded from production build.

## Not implemented or active yet

- Provider OAuth / iCloud connection, token storage, calendar selection and destination selection.
- Importing external calendars, outbound writes to both calendars, webhook/poll sync, retries, deduplication, external change conflict rules, disconnect/reconnect and connection status UI.
- The connection sheet intentionally says Not configured. It does not pretend to connect or claim phone sync. The button will need to be driven by real connection status when that backend exists.
- Database migration has NOT been applied to Supabase. Nothing from this checkpoint has been deployed.
- Christmas release is NOT armed. Migration sets `enabled=false`; leave it false until complete integration passes end-to-end tests. Do not promise this incomplete build will reveal automatically.

## Current setup blockers

Supabase IAB session is MrFuji531 with Fuz and MrFuji531's Org only. Both project `dgbbloirhopjkpnckrdp` and supplied organisation `qrrgfuueralaxvxfrifv` redirect to Fuz. Asked user to sign into the owner account. Chrome access could not attach due to the desktop browser network-policy error.

No repository secret names exist. Inspected Google Cloud account after user said they were unsure. Its All projects list contains Everyone App, two Fuz It projects and My First Project; no LJ-named project. Prepared a new project form named LJ Calendar. Automatic approval review rejected the Create action because explicit approval is required for a new external resource with possible quota/billing implications. The project was NOT created. Await explicit approval before retrying. No Supabase CLI or Deno executable was installed at inspection time. No provider client credentials have been supplied or configured.

## Next implementation work

1. Restore access to the correct Supabase project; verify project identity before installing 0011.
2. Register Google OAuth app (Calendar API), with approved fixed backend callback and app redirect. Set server-only credentials. Have James authorise his own account. Do not contact Lee or write invitations before reveal.
3. Add secure provider connections and calendar selection, owner-only credentials, shared event data only for explicitly selected calendars. Keep secrets out of frontend env, localStorage caches, existing backup exporter, logs, and generic collections.
4. Add Microsoft OAuth and iCloud CalDAV support for whichever provider Lee uses. These are separate authorisations, not a universal phone permission.
5. Persist remote event mappings and a durable sync queue. Idempotent create/update/delete to both selected destinations for LJ-created events; import personal sources without mirroring them to the other person's calendar. Handle recurrence and exceptions, revoked permissions, pagination, expired sync tokens, duplicate sources, partial failures, and all-day/DST semantics.
6. Connect real status UI and hide Connect button only after successful destination setup. Settings → Calendars remains available.
7. Verify on actual provider test calendars and both authenticated app profiles. Then enable release, deploy Pages, verify no Lee visibility before boundary, and verify post-boundary landing. Do not send a surprise-revealing notification.

## Verification

`npm run test:calendar` runs recurrence tests and an isolated PGlite PostgreSQL migration/permissions suite. `npm run typecheck` and `npm run build:pages` validate the app. Run with Node 22.18+ (type stripping enabled in script). Test runtime is development-only.

Browser checks exercised create with a three-occurrence weekly repeat, edit one instance, next-month navigation and confirmation that the later occurrence kept its original title. Mobile visual checks use 390px and 320px widths. Additional live sync and deployment checks remain required.

References: [RRule](https://github.com/jkbrzt/rrule), [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Google incremental sync](https://developers.google.com/workspace/calendar/api/guides/sync).
