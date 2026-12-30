import { DateTime } from 'npm:luxon@3.7.2'
import { zone } from './events.mjs'
const local = (t) =>
  t.date
    ? t.date + 'T00:00:00'
    : DateTime.fromISO(t.dateTime, { zone }).toFormat("yyyy-MM-dd'T'HH:mm:ss")
export function personal(items, from) {
  const rows = [], excluded = new Map()
  const skip = new Set(
    items.filter((e) => e.extendedProperties?.private?.ljCalendar === '1').map(
      (e) => e.id,
    ),
  )
  for (const e of items) {
    if (!e.recurringEventId || !e.originalStartTime) continue
    const dates = excluded.get(e.recurringEventId) || []
    dates.push(local(e.originalStartTime))
    excluded.set(e.recurringEventId, dates)
  }
  for (const e of items) {
    if (
      skip.has(e.id) || skip.has(e.recurringEventId) ||
      e.status === 'cancelled' || !e.start || !e.end || e.attendees?.some((a) =>
        a.self && a.responseStatus === 'declined'
      )
    ) continue
    const start_local = local(e.start), end_local = local(e.end)
    if (!e.recurrence && start_local.slice(0, 10) < from) continue
    const repeat = { frequency: 'none', count: null, until: null }
    if (e.recurrence) {
      Object.assign(repeat, {
        rules: e.recurrence,
        from,
        excluded: excluded.get(e.id) || [],
        zone: e.start.timeZone || zone,
      })
    }
    rows.push({
      remote: e.id,
      title: (e.summary || 'Busy').slice(0, 200),
      location: (e.location || '').slice(0, 300),
      all_day: !!e.start.date,
      start_local,
      end_local,
      repeat,
    })
  }
  return rows
}
