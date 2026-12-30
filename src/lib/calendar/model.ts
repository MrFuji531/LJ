import { DateTime } from 'luxon'
// Explicit CommonJS entry keeps Node tests and Vite on the same RRule build.
import rrule from 'rrule/dist/es5/rrule.js'
const { RRule } = rrule

export const ZONE = 'Australia/Melbourne'
export const FIRST_MONTH = '2026-12'
export const RELEASE_AT = '2026-12-24T13:00:00Z'
export const COLOURS = { together: '#D991A7', james: '#B28AFF', lee: '#FF974F' }
export const REPEATS = { none: 'Does not repeat', daily: 'Every day', weekdays: 'Every weekday (Mon–Fri)', weekly: 'Every week', fortnightly: 'Every 2 weeks', monthly: 'Every month', yearly: 'Every year' } as const
export type Repeat = { rules?:string[]; from?:string; excluded?:string[]; zone?:string; frequency: keyof typeof REPEATS; until: string | null; count: number | null }
export type EventFields = {
  title: string; location: string; start_local: string; end_local: string; all_day: boolean
}
export type CalendarEvent = EventFields & {
  together?: boolean; google?: boolean; id: string; created_by: 'james' | 'lee'; repeat: Repeat; version: number
}
export type Exception = EventFields & { event_id: string; original_start: string; cancelled: boolean }
export type Occurrence = EventFields & { event: CalendarEvent; original_start: string }
export const local = (iso: string) => DateTime.fromISO(iso, { zone: ZONE })
export const wall = (iso: string) => DateTime.fromISO(iso, { zone: 'UTC' })
export const stamp = (date: DateTime) => date.toFormat("yyyy-MM-dd'T'HH:mm:ss")
export const today = () => DateTime.now().setZone(ZONE).toISODate()!

export function validateEvent(e: EventFields, repeat: Repeat): string | null {
  if (!e.title.trim()) return 'Enter an event name.'
  if (e.title.length > 200 || e.location.length > 300) return 'The name or location is too long.'
  const start = local(e.start_local), end = local(e.end_local)
  if (!start.isValid || !end.isValid || end <= start) return 'End time must be after the start time.'
  // Luxon normalises nonexistent spring-forward times. Reject rather than silently move them.
  if (stamp(start) !== stamp(wall(e.start_local)) || stamp(end) !== stamp(wall(e.end_local))) return 'That time falls in the daylight-saving clock change. Choose another time.'
  if (start.toISODate()! < FIRST_MONTH + '-01') return 'Choose a date from December 2026 onwards.'
  if (end.diff(start, 'days').days > 366) return 'Events can last up to one year.'
  if (e.all_day && (start.hour || start.minute || end.hour || end.minute)) return 'All-day events must start and end at midnight.'
  if (!(repeat.frequency in REPEATS)) return 'Choose a repeat option.'
  if (repeat.until && (!/^\d{4}-\d{2}-\d{2}$/.test(repeat.until) || !local(repeat.until).isValid || repeat.until < start.toISODate()!)) return 'Last repeat date must be on or after the start date.'
  if (repeat.count !== null && (!Number.isInteger(repeat.count) || repeat.count < 1 || repeat.count > 999)) return 'Choose between 1 and 999 occurrences.'
  if (repeat.until && repeat.count) return 'Choose either an end date or an occurrence count.'
  return null
}

/** RRule expands floating wall times; Luxon converts each occurrence independently
 * to Melbourne time. A 7pm weekly event stays at 7pm across DST, on any device. */
export function occurrences(events: CalendarEvent[], exceptions: Exception[], from: string, to: string): Occurrence[] {
  const low = wall(from), high = wall(to)
  const result: Occurrence[] = []
  for (const event of events) {
    const start = wall(event.start_local), end = wall(event.end_local)
    const duration = end.toMillis() - start.toMillis()
    const edits = exceptions.filter(x => x.event_id === event.id)
    const editedKeys = new Set(edits.map(x => stamp(wall(x.original_start))))
    let starts: Date[]
    if(event.google && event.repeat.rules){
      const r=event.repeat, tz=r.zone||ZONE
      const floating=(d:DateTime)=>wall(stamp(d.setZone(tz)))
      const base=event.all_day?start:floating(local(event.start_local))
      try{
        // rrulestr reads the dtstart option only for a single rule. Sets with
        // EXDATE/RDATE need an explicit DTSTART or they default to the current clock.
        const compact = (d:DateTime) => d.toFormat("yyyyMMdd'T'HHmmss")
        const lines = event.repeat.rules.map(line => {
          const dates = /^(EXDATE|RDATE)([^:]*):(.+)$/i.exec(line)
          if (!dates) return line.replace(/UNTIL=(\d{8}T\d{6}Z)/, (_, iso) => 'UNTIL='+compact(floating(local(iso))))
          const zone = /;TZID=([^;]+)/i.exec(dates[2])?.[1] ?? tz
          const values = dates[3].split(',').map(iso => {
            if (/^\d{8}$/.test(iso)) return iso
            return compact(floating(DateTime.fromISO(iso,{zone})))
          })
          return dates[1]+':'+values.join(',')
        })
        if(lines.some(l=>/FREQ=(SECONDLY|MINUTELY)/.test(l)))continue
        const rule=rrule.rrulestr(['DTSTART:'+compact(base), ...lines].join('\n'))
        starts=rule.between(low.minus({milliseconds:duration,days:2}).toJSDate(),high.plus({days:2}).toJSDate(),true)
          .map(date=>event.all_day?date:wall(stamp(DateTime.fromISO(stamp(DateTime.fromJSDate(date,{zone:'UTC'})),{zone:tz}).setZone(ZONE))).toJSDate())
          .filter(date=>date.toISOString().slice(0,10)>=r.from!&&!r.excluded?.includes(date.toISOString().slice(0,19)))
      }catch{continue}
    }else if (event.repeat.frequency === 'none') starts = [start.toJSDate()]
    else {
      const f = event.repeat.frequency
      const freq = f === 'monthly' ? RRule.MONTHLY : f === 'yearly' ? RRule.YEARLY : f === 'weekly' || f === 'fortnightly' ? RRule.WEEKLY : RRule.DAILY
      const rule = new RRule({ freq, dtstart: start.toJSDate(), interval: f === 'fortnightly' ? 2 : 1,
        byweekday: f === 'weekdays' ? [RRule.MO, RRule.TU, RRule.WE, RRule.TH, RRule.FR] : undefined,
        count: event.repeat.count ?? undefined,
        until: event.repeat.until ? wall(event.repeat.until).endOf('day').toJSDate() : undefined,
      })
      starts = rule.between(low.minus({ milliseconds: duration }).toJSDate(), high.toJSDate(), true)
    }
    for (const date of starts) {
      const s = DateTime.fromJSDate(date, { zone: 'UTC' }), key = stamp(s)
      if (editedKeys.has(key)) continue
      // RFC-style skip for occurrences in the missing DST hour.
      if (stamp(local(key)) !== key) continue
      const finish = s.plus({ milliseconds: duration })
      if (s < high && finish > low) result.push({ ...event, event, original_start: key, start_local: key, end_local: stamp(finish) })
    }
    // Include moved occurrences even when their original date lies outside the range.
    for (const edit of edits) {
      if (!edit.cancelled && wall(edit.start_local) < high && wall(edit.end_local) > low) result.push({ ...edit, event, original_start: stamp(wall(edit.original_start)) })
    }
  }
  return result.sort((a, b) => a.start_local.localeCompare(b.start_local) || a.title.localeCompare(b.title))
}

export function repeatLabel(repeat: Repeat) {
  if(repeat.rules)return 'Repeats'
  return REPEATS[repeat.frequency] + (repeat.frequency === 'none' ? '' : repeat.count ? ` · ${repeat.count} occurrences` : repeat.until ? ` · Until ${local(repeat.until).toFormat('d MMM yyyy')}` : '')
}
