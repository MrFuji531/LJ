import { Personal } from '../components/Personal'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Fab, Field, Sheet, useConfirm, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import type { Profile } from '../lib/session'
import { readCalendar, saveEvent, deleteEvent } from '../lib/calendar/api'
import { COLOURS, FIRST_MONTH, REPEATS, local, wall, stamp, today, occurrences, repeatLabel, validateEvent, type CalendarEvent, type EventFields, type Exception, type Occurrence, type Repeat } from '../lib/calendar/model'
import './Calendar.css'
import { sb } from '../lib/supabase'
const colour = (e:CalendarEvent) => COLOURS[e.together ? 'together' : e.created_by]

const nameOf = (who: 'james' | 'lee') => who === 'james' ? 'James' : 'Lee'
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.'
export type CalendarStore = {
  read: typeof readCalendar; save: typeof saveEvent; remove: typeof deleteEvent
}
const remote: CalendarStore = { read: readCalendar, save: saveEvent, remove: deleteEvent }

export function CalendarTab({ me, target, store = remote }: {
  me: Profile; target?: {day:string} | null; store?: CalendarStore
}) {
  const [initialDay] = useState(() => {
    const url = new URL(location.href)
    const requested = url.searchParams.get('ljDay') || target?.day
    if (requested) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(requested) && local(requested).isValid && requested >= FIRST_MONTH + '-01') return requested
    }
    return today() < FIRST_MONTH + '-01' ? FIRST_MONTH + '-01' : today()
  })
  useEffect(() => {
    const url = new URL(location.href)
    if (url.searchParams.has('ljDay')) {
      url.searchParams.delete('ljDay')
      history.replaceState(history.state, '', url)
    }
  }, [])
  const [month, setMonth] = useState(() => local(initialDay).startOf('month'))
  const [selected, setSelected] = useState(initialDay)
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [exceptions, setExceptions] = useState<Exception[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [detail, setDetail] = useState<Occurrence | null>(null)
  const [editor, setEditor] = useState<{ occurrence?: Occurrence; scope: 'one' | 'series' } | null>(null)
  const [busy, setBusy] = useState(false)
  const handled = useRef(target)
  useEffect(() => {
    if (!target || handled.current === target || busy || editor) return
    handled.current = target
    setDetail(null)
    setMonth(local(target.day).startOf('month'))
    setSelected(target.day)
  }, [target, busy, editor])
  const toast = useToast(), confirm = useConfirm()
  const alive = useRef(true), request = useRef(0)
  const refresh = useCallback(async () => {
    const seq = ++request.current
    try {
      const data = await store.read()
      if (!alive.current || seq !== request.current) return
      setEvents(data.events); setExceptions(data.exceptions); setError('')
    } catch (e) { if (alive.current && seq === request.current) setError(message(e)) }
    finally { if (alive.current && seq === request.current) setLoading(false) }
  }, [store])
  useEffect(() => {
    alive.current = true
    void refresh()
    const update = () => { if (!document.hidden) void refresh() }
    const interval = window.setInterval(update, 30000)
    window.addEventListener('online', update); document.addEventListener('visibilitychange', update)
    return () => { alive.current = false; window.clearInterval(interval); window.removeEventListener('online', update); document.removeEventListener('visibilitychange', update) }
  }, [refresh])
  const items = useMemo(() => occurrences(events, exceptions, month.toISODate()!, month.plus({ months: 1 }).toISODate()!), [events, exceptions, month])
  const onDay = (date: string) => items.filter(x => wall(x.start_local) < wall(date).plus({ days: 1 }) && wall(x.end_local) > wall(date))
  const days = Array.from({ length: month.daysInMonth! }, (_, i) => month.plus({ days: i }))
  const moveMonth = (delta: number) => {
    const next = month.plus({ months: delta })
    if (next.toFormat('yyyy-MM') < FIRST_MONTH) return
    setMonth(next); setSelected(next.toISODate()!)
  }
  const attend = async (e:CalendarEvent) => {
    if (busy) return
    if(e.together && !await confirm({title:'Leave this event?',confirmLabel:'Leave event'})) return
    setBusy(true)
    try {
      const {error}=await sb()!.rpc('lj_attend',{event_key:e.id,joining:!e.together})
      if(error) throw error
      setDetail(null)
      await refresh()
    } catch {toast('Couldn’t update attendance. Try again.', 'bad')}
    finally {setBusy(false)}
  }
  const beginEdit = (scope: 'one' | 'series') => { setEditor({ occurrence: detail!, scope }); setDetail(null) }
  const remove = async (scope: 'one' | 'series') => {
    if (!detail || busy) return
    if (!await confirm({ title: scope === 'one' ? 'Delete this occurrence?' : 'Delete this event?', body: scope === 'series' && detail.event.repeat.frequency !== 'none' ? 'This deletes the entire series, including past events and individual changes.' : undefined, danger: true, confirmLabel: 'Delete' })) return
    setBusy(true)
    try { await store.remove(detail.event.id, detail.event.version, scope === 'one' ? detail.original_start : null); setDetail(null); await refresh(); toast('Event deleted', 'good') }
    catch (e) { toast(message(e), 'bad'); void refresh() }
    finally { setBusy(false) }
  }
  return <>
    <section className="our-calendar" style={{ '--calendar-person': COLOURS[me.slug] } as React.CSSProperties}>
      <div className="cal-month-head">
        <div><h1 className="display">{month.toFormat('MMMM')}</h1><span className="cal-year">{month.year}</span></div>
        <div className="cal-arrows"><button aria-label="Previous month" disabled={month.toFormat('yyyy-MM') === FIRST_MONTH} onClick={() => moveMonth(-1)}>‹</button><button aria-label="Next month" onClick={() => moveMonth(1)}>›</button></div>
      </div>
      <div className="cal-legend"><span style={{ color: COLOURS.lee }}>● <span>Lee</span></span><span style={{ color: COLOURS.james }}>● <span>James</span></span><span style={{color:COLOURS.together}}>● <span>Together</span></span><button onClick={() => { const d = local(today()); if (d.toFormat('yyyy-MM') >= FIRST_MONTH) { setMonth(d.startOf('month')); setSelected(d.toISODate()!) } }}>Today</button></div>
      <div className="cal-grid" aria-label={month.toFormat('MMMM yyyy')}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span className="cal-weekday" key={d}>{d}</span>)}
        {Array.from({ length: month.weekday - 1 }, (_, i) => <span key={`blank${i}`} />)}
        {days.map(day => {
          const date = day.toISODate()!, dayItems = onDay(date)
          return <button key={date} className={`cal-day ${date === selected ? 'selected' : ''} ${date === today() ? 'today' : ''}`} aria-label={`${day.toFormat('d MMMM yyyy')}, ${dayItems.length} events`} aria-pressed={date === selected} onClick={() => setSelected(date)}>
            <span>{day.day}</span><span className="cal-dots">{(['lee', 'james','together'] as const).map(who => dayItems.some(x => (x.event.together?'together':x.event.created_by) === who) ? <i key={who} style={{ background: COLOURS[who] }} /> : null)}</span>
          </button>
        })}
      </div>
      <div className="cal-agenda-head"><h2 className="display">{local(selected).toFormat('cccc d MMMM')}</h2><button aria-label="Refresh calendar" disabled={busy} onClick={() => void refresh()}><Icon name="cloud" size={16} /></button></div>
      {error && <p className="cal-error" role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p>}
      {loading ? <p className="cal-empty" role="status">Loading calendar…</p> : onDay(selected).length === 0 ? <p className="cal-empty">No events</p> : onDay(selected).map(item => <div key={`${item.event.id}-${item.original_start}`}><button data-entry={item.event.id} className="cal-event" style={{ borderLeftColor: colour(item.event) }} onClick={() => setDetail(item)}>
        <span className="cal-event-time">{item.all_day ? 'All day' : local(item.start_local).toFormat('h:mm a')}</span><span className="cal-event-body"><strong>{item.title}</strong>{item.location && <small>{item.location}</small>}<small style={{ color: colour(item.event) }}>{item.event.together?'Lee & James':nameOf(item.event.created_by)}{(item.event.repeat.rules || item.event.repeat.frequency !== 'none') && ' · Repeats'}</small></span><Icon name="chevron" size={14} />
      </button>
      {item.event.created_by!==me.slug && !item.event.together && <button disabled={busy} className="cal-join" onClick={()=>void attend(item.event)}>I’m going as well</button>}
      </div>)}
      {store===remote && <Personal who={me.slug} refresh={refresh} />}
    </section>
    <Fab label="Add event" onClick={() => setEditor({ scope: 'series' })} />
    <Sheet open={!!detail} onClose={() => { if (!busy) setDetail(null) }} title={detail?.title}>
      {detail && <div className="cal-detail">
        <p style={{ color: colour(detail.event) }}>{detail.event.together?'Lee & James':nameOf(detail.event.created_by)}{detail.event.google && ' · Google Calendar'}</p>
        <p>{local(detail.start_local).toFormat('cccc d MMMM yyyy')}</p>
        <p>{detail.all_day ? `All day${wall(detail.end_local).diff(wall(detail.start_local), 'days').days > 1 ? ` · Until ${wall(detail.end_local).minus({ days: 1 }).toFormat('d MMM yyyy')}` : ''}` : `${local(detail.start_local).toFormat('h:mm a')} – ${local(detail.end_local).toFormat('d MMM, h:mm a')} · Melbourne`}</p>
        {detail.location && <p>{detail.location}</p>}
        <p>{repeatLabel(detail.event.repeat)}</p>
        {detail.event.created_by!==me.slug && <button className="btn btn-accent btn-block" disabled={busy} onClick={()=>void attend(detail.event)}>{detail.event.together?'I’m no longer going':'I’m going as well'}</button>}
        {!detail.event.google && (detail.event.repeat.frequency !== 'none' ? <><button className="btn btn-accent btn-block" disabled={busy} onClick={() => beginEdit('one')}>Edit this occurrence</button><button className="btn btn-quiet btn-block" disabled={busy} onClick={() => beginEdit('series')}>Edit whole series</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('one')}>Delete this occurrence</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('series')}>Delete whole series</button></> : <><button className="btn btn-accent btn-block" disabled={busy} onClick={() => beginEdit('series')}>Edit event</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('series')}>Delete event</button></>)}
      </div>}
    </Sheet>
    {editor && <EventEditor me={me} day={selected} editor={editor} onClose={() => setEditor(null)} onSave={async (fields, repeat, id) => {
      const event = editor.occurrence?.event
      await store.save({ ...fields, repeat }, event?.id ?? id, event?.version ?? null, editor.scope === 'one' ? editor.occurrence!.original_start : null)
      setEditor(null); await refresh(); toast('Event saved', 'good')
    }} />}
  </>
}

function EventEditor({ me, day, editor, onClose, onSave }: {
  me: Profile; day: string; editor: { occurrence?: Occurrence; scope: 'one' | 'series' }; onClose: () => void
  onSave: (fields: EventFields, repeat: Repeat, id: string) => Promise<void>
}) {
  const original = editor.scope === 'one' ? editor.occurrence : editor.occurrence?.event
  const [id] = useState(() => crypto.randomUUID())
  const [title, setTitle] = useState(original?.title ?? '')
  const [location, setLocation] = useState(original?.location ?? '')
  const [allDay, setAllDay] = useState(original?.all_day ?? false)
  const [startDate, setStartDate] = useState(original?.start_local.slice(0, 10) ?? day)
  const [endDate, setEndDate] = useState(original ? (original.all_day ? wall(original.end_local).minus({ days: 1 }).toISODate()! : original.end_local.slice(0, 10)) : day)
  const [startTime, setStartTime] = useState(original?.start_local.slice(11, 16) ?? '19:00')
  const [endTime, setEndTime] = useState(original?.end_local.slice(11, 16) ?? '20:00')
  const oldRepeat = editor.occurrence?.event.repeat
  const [frequency, setFrequency] = useState<Repeat['frequency']>(oldRepeat?.frequency ?? 'none')
  const [ending, setEnding] = useState(oldRepeat?.until ? 'date' : oldRepeat?.count ? 'count' : 'never')
  const [until, setUntil] = useState(oldRepeat?.until ?? '')
  const [count, setCount] = useState(oldRepeat?.count ?? 10)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const confirm = useConfirm()
  const submitting = useRef(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (submitting.current) return
    const fields: EventFields = { title: title.trim(), location: location.trim(), all_day: allDay, start_local: `${startDate}T${allDay ? '00:00' : startTime}:00`, end_local: allDay ? stamp(wall(endDate).plus({ days: 1 })) : `${endDate}T${endTime}:00` }
    const repeat: Repeat = editor.scope === 'one' ? { frequency: 'none', until: null, count: null } : { frequency, until: frequency !== 'none' && ending === 'date' ? until : null, count: frequency !== 'none' && ending === 'count' ? count : null }
    const invalid = validateEvent(fields, repeat)
    if (invalid) { setError(invalid); return }
    submitting.current = true; setBusy(true); setError('')
    try {
      if (editor.scope === 'series' && oldRepeat && oldRepeat.frequency !== 'none' && !await confirm({ title: 'Update the whole series?', body: 'This changes past and future events and removes individual occurrence changes.', confirmLabel: 'Update series' })) return
      await onSave(fields, repeat, id)
    } catch (e) { setError(message(e)) }
    finally { submitting.current = false; setBusy(false) }
  }
  return <Sheet open onClose={() => { if (!busy) onClose() }} title={original ? editor.scope === 'one' ? 'Edit occurrence' : 'Edit event' : 'Add event'} footer={<button className="btn btn-accent" type="submit" form="calendar-event-form" disabled={busy}>{busy ? 'Saving…' : 'Save event'}</button>}>
    <form id="calendar-event-form" onSubmit={save} className="cal-form">
      <p style={{ color: COLOURS[editor.occurrence?.event.created_by ?? me.slug] }}>{nameOf(editor.occurrence?.event.created_by ?? me.slug)}</p>
      <Field label="Event name"><input value={title} maxLength={200} onChange={e => setTitle(e.target.value)} required /></Field>
      <label className="cal-all-day">All day<input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} /></label>
      <div className="cal-date-row"><Field label="Starts"><input type="date" value={startDate} min={FIRST_MONTH + '-01'} required onChange={e => { setStartDate(e.target.value); if (endDate < e.target.value) setEndDate(e.target.value) }} /></Field>{!allDay && <Field label="Start time"><input type="time" value={startTime} required onChange={e => setStartTime(e.target.value)} /></Field>}</div>
      <div className="cal-date-row"><Field label="Ends"><input type="date" value={endDate} min={startDate} required onChange={e => setEndDate(e.target.value)} /></Field>{!allDay && <Field label="End time"><input type="time" value={endTime} required onChange={e => setEndTime(e.target.value)} /></Field>}</div>
      <p className="cal-sync-note">Melbourne time</p>
      {editor.scope === 'series' && <><Field label="Repeat"><select value={frequency} onChange={e => setFrequency(e.target.value as Repeat['frequency'])}>{Object.entries(REPEATS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      {frequency !== 'none' && <><Field label="Repeat ends"><select value={ending} onChange={e => setEnding(e.target.value)}><option value="never">Never</option><option value="date">On a date</option><option value="count">After a number of occurrences</option></select></Field>
        {ending === 'date' && <Field label="Last repeat date"><input type="date" value={until} min={startDate} required onChange={e => setUntil(e.target.value)} /></Field>}
        {ending === 'count' && <Field label="Occurrences, including the first event"><input type="number" value={count} min={1} max={999} step={1} required onChange={e => setCount(Number(e.target.value))} /></Field>}
        {(frequency === 'monthly' || frequency === 'yearly') && <p className="cal-sync-note">Dates that don’t exist in a month or year are skipped.</p>}
      </>}</>}
      <Field label="Location · Optional"><input value={location} maxLength={300} onChange={e => setLocation(e.target.value)} /></Field>
      {error && <p role="alert" className="cal-error">{error}</p>}
    </form>
  </Sheet>
}
