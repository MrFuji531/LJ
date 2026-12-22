import { sb, getConfig } from '../supabase'
import type { CalendarEvent, EventFields, Exception, Repeat } from './model'

function client() { const c = sb(); if (!c) throw new Error('Sign in to use Our Calendar.'); return c }
export async function calendarAccess(): Promise<{ available: boolean; released: boolean }> {
  try {
    const { data, error } = await client().rpc('lj_calendar_access')
    if (!error && data) return data
  } catch { /* Unavailable access checks must keep the calendar hidden. */ }
  return { available: false, released: false }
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
  const [events, exceptions] = await Promise.all([
    readAll<CalendarEvent>('lj_calendar_events', ['id']),
    readAll<Exception>('lj_calendar_exceptions', ['event_id', 'original_start']),
  ])
  return { events, exceptions }
}
export async function saveEvent(event: EventFields & { repeat: Repeat }, id: string, version: number | null, occurrence: string | null) {
  const { error } = await client().rpc('lj_calendar_save', { p_id: id, p_version: version, p_occurrence: occurrence, p_event: event })
  if (error) throw new Error(error.message.includes('changed') ? 'This event changed on another phone. Close it and reopen it before saving.' : 'Could not save the event. Check your connection and try again.')
}
export async function deleteEvent(id: string, version: number, occurrence: string | null) {
  const { error } = await client().rpc('lj_calendar_delete', { p_id: id, p_version: version, p_occurrence: occurrence })
  if (error) throw new Error(error.message.includes('changed') ? 'This event changed on another phone. Reopen it before deleting.' : 'Could not delete the event. Please try again.')
}

export type SyncMonth = { provider?:string; outlook?:boolean; connected: boolean; pending: boolean; issue: boolean; events: CalendarEvent[] }
export async function calendarRequest<T>(action: string, payload = {}): Promise<T> {
  if(getConfig().url!=='https://dgbbloirhopjkpnckrdp.supabase.co') throw new Error('Use the LJ server to connect calendars.')
  const {data,error}=await client().functions.invoke('calendar-google-callback',{body:{ action,...payload }})
  if(error)throw new Error('Could not reach your calendar. Try again or reconnect.')
  return data as T
}
