import { sb } from '../supabase'
import type { CalendarEvent, EventFields, Exception, Repeat } from './model'

function client() { const c = sb(); if (!c) throw new Error('Sign in to use Our Calendar.'); return c }
export async function calendarAccess(timeout = 5000, arrival = false): Promise<{ available: boolean; released: boolean; widgetDay?: string } | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeout)
    const { data, error } = await Promise.resolve(client().rpc(arrival ? 'lj_widget_arrival' : 'lj_calendar_access').abortSignal(controller.signal)).finally(() => clearTimeout(timer))
    if (!error && data) return data
  } catch { /* Unavailable access checks must keep the calendar hidden. */ }
  return null
}
export async function readCalendar() {
  async function readAll<T>(table: string, keys: string[]): Promise<T[]> {
    const rows: T[] = []
    for (let offset = 0; ; offset += 500) {
      let query = client().from(table).select('*')
      for (const key of keys) query = query.order(key)
      const { data, error } = await query.range(offset, offset + 499)
      if (error) throw new Error('Could not load the calendar. Try again when you’re online.')
      rows.push(...data as T[])
      if (data.length < 500) return rows
    }
  }
  const [events, exceptions, personal] = await Promise.all([
    readAll<CalendarEvent>('lj_calendar_events', ['id']),
    readAll<Exception>('lj_calendar_exceptions', ['event_id', 'original_start']),
    readAll<CalendarEvent>('lj_google_events',['id']),
  ])
  return { events:events.concat(personal), exceptions }
}
export async function saveEvent(event: EventFields & { repeat: Repeat }, id: string, version: number | null, occurrence: string | null) {
  const { error } = await client().rpc('lj_calendar_save', { p_id: id, p_version: version, p_occurrence: occurrence, p_event: event })
  if (error) throw new Error(error.message.includes('changed') ? 'This event changed on another phone. Close it and reopen it before saving.' : 'Could not save the event. Check your connection and try again.')
}
export async function deleteEvent(id: string, version: number, occurrence: string | null) {
  const { error } = await client().rpc('lj_calendar_delete', { p_id: id, p_version: version, p_occurrence: occurrence })
  if (error) throw new Error(error.message.includes('changed') ? 'This event changed on another phone. Reopen it before deleting.' : 'Could not delete the event. Please try again.')
}
