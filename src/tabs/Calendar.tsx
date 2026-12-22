import {CalendarConnections} from './CalendarConnections'
import {calendarRequest,type SyncMonth} from '../lib/calendar/api'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Fab, Field, Sheet, useConfirm, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import type { Profile } from '../lib/session'
import { readCalendar, saveEvent, deleteEvent } from '../lib/calendar/api'
import { COLOURS, FIRST_MONTH, REPEATS, local, wall, stamp, today, occurrences, repeatLabel, validateEvent, type CalendarEvent, type EventFields, type Exception, type Occurrence, type Repeat } from '../lib/calendar/model'
import './Calendar.css'

const nameOf = (who: 'james' | 'lee') => who === 'james' ? 'James' : 'Lee'
const message = (e: unknown) => e instanceof Error ? e.message : 'Something went wrong. Please try again.'
export type CalendarStore = {
  read: typeof readCalendar; save: typeof saveEvent; remove: typeof deleteEvent
}
const remote: CalendarStore = { read: readCalendar, save: saveEvent, remove: deleteEvent }

export function CalendarTab({ me, connectionsOpen = false, onCloseConnections, store = remote }: {
  me: Profile; connectionsOpen?: boolean; onCloseConnections?: () => void; store?: CalendarStore
}) {
  const [month, setMonth] = useState(() => local(today() < FIRST_MONTH + '-01' ? FIRST_MONTH + '-01' : today()).startOf('month'))
  const [selected, setSelected] = useState(() => today() < FIRST_MONTH + '-01' ? FIRST_MONTH + '-01' : today())
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [exceptions, setExceptions] = useState<Exception[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [connection, setConnection] = useState(false)
  const [detail, setDetail] = useState<Occurrence | null>(null)
  const [editor, setEditor] = useState<{ occurrence?: Occurrence; scope: 'one' | 'series' } | null>(null)
  const [busy, setBusy] = useState(false)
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
  const [sync,setSync]=useState<SyncMonth|null>(null)
  const [revision,bump]=useState(0)
  const returned=useRef(false)
  useEffect(()=>{
    if(store!==remote)return
    let active=true, working=false
    const pull=async()=>{
      if(working||document.hidden)return
      working=true
      try{
        const data=await calendarRequest<SyncMonth>('month',{month:month.toFormat('yyyy-MM')})
        if(!active)return
        setSync(data)
        if(!returned.current){
          returned.current=true
          const status=new URLSearchParams(location.search).get('calendar')
          if(data.pending||status==='failed')setConnection(true)
          if(status==='failed')toast('Your calendar wasn’t connected. Try again.', 'bad')
          if(status)history.replaceState(null,'',location.pathname)
        }
      }catch{if(active)setSync(old=>({...old,connected:old?.connected??false,pending:false,issue:true,events:[]}))}
      finally{working=false}
    }
    void pull()
    const id=setInterval(pull,60000)
    document.addEventListener('visibilitychange',pull)
    return ()=>{active=false;clearInterval(id);document.removeEventListener('visibilitychange',pull)}
  },[month,store,revision,toast])
  const items = useMemo(() => occurrences([...events,...(sync?.events||[])], exceptions, month.toISODate()!, month.plus({ months: 1 }).toISODate()!), [events, exceptions, month,sync])
  const onDay = (date: string) => items.filter(x => wall(x.start_local) < wall(date).plus({ days: 1 }) && wall(x.end_local) > wall(date))
  const days = Array.from({ length: month.daysInMonth! }, (_, i) => month.plus({ days: i }))
  const moveMonth = (delta: number) => {
    const next = month.plus({ months: delta })
    if (next.toFormat('yyyy-MM') < FIRST_MONTH) return
    setMonth(next); setSelected(next.toISODate()!)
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
      {sync?.issue&&<button className="cal-connect" onClick={()=>setConnection(true)}>Calendar sync needs attention</button>}
      {(!sync?.connected&&(sync||store!==remote))&&<button className="cal-connect"  onClick={() => setConnection(true)}><Icon name="calendar" size={20} /><span>{sync?.pending?'Choose your calendars':'Connect your calendar'}</span><Icon name="chevron" size={16} /></button>}
      <div className="cal-month-head">
        <div><h1 className="display">{month.toFormat('MMMM')}</h1><span className="cal-year">{month.year}</span></div>
        <div className="cal-arrows"><button aria-label="Previous month" disabled={month.toFormat('yyyy-MM') === FIRST_MONTH} onClick={() => moveMonth(-1)}>‹</button><button aria-label="Next month" onClick={() => moveMonth(1)}>›</button></div>
      </div>
      <div className="cal-legend"><span style={{ color: COLOURS.lee }}>● <span>Lee</span></span><span style={{ color: COLOURS.james }}>● <span>James</span></span><button onClick={() => { const d = local(today()); if (d.toFormat('yyyy-MM') >= FIRST_MONTH) { setMonth(d.startOf('month')); setSelected(d.toISODate()!) } }}>Today</button></div>
      <div className="cal-grid" aria-label={month.toFormat('MMMM yyyy')}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <span className="cal-weekday" key={d}>{d}</span>)}
        {Array.from({ length: month.weekday - 1 }, (_, i) => <span key={`blank${i}`} />)}
        {days.map(day => {
          const date = day.toISODate()!, dayItems = onDay(date)
          return <button key={date} className={`cal-day ${date === selected ? 'selected' : ''} ${date === today() ? 'today' : ''}`} aria-label={`${day.toFormat('d MMMM yyyy')}, ${dayItems.length} events`} aria-pressed={date === selected} onClick={() => setSelected(date)}>
            <span>{day.day}</span><span className="cal-dots">{(['lee', 'james'] as const).map(who => dayItems.some(x => x.event.created_by === who) ? <i key={who} style={{ background: COLOURS[who] }} /> : null)}</span>
          </button>
        })}
      </div>
      <div className="cal-agenda-head"><h2 className="display">{local(selected).toFormat('cccc d MMMM')}</h2><button aria-label="Refresh calendar" disabled={busy} onClick={() => void refresh()}><Icon name="cloud" size={16} /></button></div>
      {error && <p className="cal-error" role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p>}
      {loading ? <p className="cal-empty" role="status">Loading calendar…</p> : onDay(selected).length === 0 ? <p className="cal-empty">No events</p> : onDay(selected).map(item => <button key={`${item.event.id}-${item.original_start}`} className="cal-event" style={{ borderLeftColor: COLOURS[item.event.created_by] }} onClick={() => setDetail(item)}>
        <span className="cal-event-time">{item.all_day ? 'All day' : local(item.start_local).toFormat('h:mm a')}</span><span className="cal-event-body"><strong>{item.title}</strong>{item.location && <small>{item.location}</small>}<small style={{ color: COLOURS[item.event.created_by] }}>{nameOf(item.event.created_by)}{item.event.repeat.frequency !== 'none' && ' · Repeats'}</small></span><Icon name="chevron" size={14} />
      </button>)}
    </section>
    <Fab label="Add event" onClick={() => setEditor({ scope: 'series' })} />
    <CalendarConnections provider={sync?.provider} outlook={!!sync?.outlook} preview={store!==remote} connected={!!sync?.connected} pending={!!sync?.pending} reload={()=>{setSync(null);bump(x=>x+1)}} open={connection || connectionsOpen} onClose={() => { setConnection(false); onCloseConnections?.() }} />
    <Sheet open={!!detail} onClose={() => { if (!busy) setDetail(null) }} title={detail?.title}>
      {detail && <div className="cal-detail">
        <p style={{ color: COLOURS[detail.event.created_by] }}>Added by {nameOf(detail.event.created_by)}</p>
        <p>{local(detail.start_local).toFormat('cccc d MMMM yyyy')}</p>
        <p>{detail.all_day ? `All day${wall(detail.end_local).diff(wall(detail.start_local), 'days').days > 1 ? ` · Until ${wall(detail.end_local).minus({ days: 1 }).toFormat('d MMM yyyy')}` : ''}` : `${local(detail.start_local).toFormat('h:mm a')} – ${local(detail.end_local).toFormat('d MMM, h:mm a')} · Melbourne`}</p>
        {detail.location && <p>{detail.location}</p>}
        <p>{repeatLabel(detail.event.repeat)}</p>
        <p className="cal-sync-note">{detail.event.id.includes('/')?'Edit this event in its original calendar.':'Saved in Our Calendar.'}</p>
        {detail.event.id.includes('/')?null:detail.event.repeat.frequency !== 'none' ? <><button className="btn btn-accent btn-block" disabled={busy} onClick={() => beginEdit('one')}>Edit this occurrence</button><button className="btn btn-quiet btn-block" disabled={busy} onClick={() => beginEdit('series')}>Edit whole series</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('one')}>Delete this occurrence</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('series')}>Delete whole series</button></> : <><button className="btn btn-accent btn-block" disabled={busy} onClick={() => beginEdit('series')}>Edit event</button><button className="btn btn-danger btn-block" disabled={busy} onClick={() => void remove('series')}>Delete event</button></>}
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
      <p className="cal-sync-note">Shared with both of you and copied to connected calendars.</p>
      {error && <p role="alert" className="cal-error">{error}</p>}
    </form>
  </Sheet>
}
