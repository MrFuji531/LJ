import { useCallback, useEffect, useState } from 'react'
import { sb } from '../lib/supabase'
import { local } from '../lib/calendar/model'
import type { ProfileSlug } from '../lib/session'
import { Sheet } from './ui'

export async function calendarCall(
  action: string,
  params: Record<string, unknown> = {},
) {
  const { data, error } = await sb()!.functions.invoke(
    'calendar-google-callback',
    { body: { action, ...params } },
  )
  if (error) throw error
  return data
}
type Status = {
  pending: boolean
  connected: boolean
  issue: boolean
  destination: string
  synced: string
}
type Review = {
  destination: string
  from: string
  series: number
  events: number
  wrong?: boolean
}
export function Personal(
  { who, refresh }: { who: ProfileSlug; refresh: () => void },
) {
  const flag = 'lj.google.' + who
  const [status, set] = useState<Status>(), [review, show] = useState<Review>()
  const [open, toggle] = useState(!!localStorage.getItem(flag)),
    [busy, working] = useState(false)
  const [error, fail] = useState(''),
    [remove, ask] = useState(false),
    [clear, check] = useState(false)
  const [waiting, wait] = useState(!!localStorage.getItem(flag))
  const load = useCallback(async () => {
    try {
      const state: Status = await calendarCall('status')
      set(state)
      if (state.pending) {
        wait(false)
        toggle(true)
        localStorage.removeItem(flag)
        show(await calendarCall('account'))
      } else if (
        localStorage.getItem(flag) &&
        Date.now() - Number(localStorage.getItem(flag)) > 600000
      ) {
        localStorage.removeItem(flag)
        wait(false)
        fail('Sign-in expired. Try again.')
      }
    } catch {
      fail('Couldn’t load Google Calendar. Try again.')
    }
  }, [flag])
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!waiting) return
    const resume = () => {
      if (!document.hidden) void load()
    }
    const timer = setInterval(resume, 4000)
    document.addEventListener('visibilitychange', resume)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [waiting, load])
  async function act(action: string) {
    working(true)
    fail('')
    try {
      if (action === 'review') {
        show(await calendarCall('review', { destination: review?.destination }))
        return
      }
      if (action === 'start') {
        const { url } = await calendarCall(action)
        localStorage.setItem(flag, String(Date.now()))
        wait(true)
        show(undefined)
        location.assign(url)
        return
      }
      await calendarCall(action, {
        destination: review?.destination,
        from: review?.from,
        clear,
      })
      localStorage.removeItem(flag)
      wait(false)
      show(undefined)
      ask(false)
      check(false)
      await load()
      refresh()
    } catch {
      fail('Couldn’t finish. Please try again.')
    } finally {
      working(false)
    }
  }
  const button = (label: string, action: string, quiet = false) => (
    <button
      disabled={busy}
      className={'btn btn-block ' + (quiet ? 'btn-quiet' : 'btn-accent')}
      onClick={() => void act(action)}
    >
      {label}
    </button>
  )
  const connected = status?.connected
  return (
    <>
      <button
        className='cal-connect' disabled={busy}
        onClick={() => {
          toggle(true)
          if(!status || status.pending || status.connected) void load()
          else if(!waiting) void act('start')
        }}
      >
        {status?.issue
          ? 'Reconnect Google Calendar'
          : connected
          ? 'Manage sync'
          : 'Connect Google Calendar'}
      </button>
      <Sheet
        open={open}
        title={remove
          ? 'Disconnect Personal?'
          : review?.from
          ? 'Review import'
          : 'Calendar sync'}
        onClose={() => {
          if (!busy) {
            toggle(false)
            ask(false)
          }
        }}
      >
        <div className='set-block'>
          {error && <p className='cal-error' role='alert'>{error}</p>}
          {busy
            ? (
              <p role='status'>
                {review ? 'Syncing Personal…' : 'Connecting…'}
              </p>
            )
            : remove
            ? (
              <>
                <label className='cal-all-day'>
                  Remove Google imports from LJ<input
                    type='checkbox'
                    checked={clear}
                    onChange={(e) => check(e.target.checked)}
                  />
                </label>
                {button('Disconnect', 'disconnect')}
                <button className='btn btn-quiet' onClick={() => ask(false)}>
                  Cancel
                </button>
              </>
            )
            : waiting
            ? (
              <>
                <p>Waiting for Google…</p>
                {button('Cancel', 'cancel', true)}
              </>
            )
            : review
            ? (
              <>
                {review.wrong
                  ? <p>Choose your connected personal account.</p>
                  : (
                    <>
                      <div className='set-status'>{review.destination}</div>
                      {!review.from
                        ? button('Use this personal calendar', 'review')
                        : (
                          <>
                            <strong>All future events</strong>
                            <span>
                              From {local(review.from).toFormat('d MMM yyyy')}
                            </span>
                            <div className='set-status'>
                              {review.events} events · {review.series}{' '}
                              repeating series
                            </div>
                            {button('Import all & start sync', 'confirm')}
                          </>
                        )}
                    </>
                  )}
                {button('Change account', 'start', true)}
                {button('Cancel', 'cancel', true)}
              </>
            )
            : connected
            ? (
              <>
                <div className='set-status'>{status?.destination}</div>
                {status?.issue
                  ? button('Reconnect Google Calendar', 'start')
                  : <p>{status?.synced ? 'Connected' : 'Syncing…'}</p>}
                <button className='btn btn-quiet' onClick={() => ask(true)}>
                  Disconnect Google Calendar
                </button>
              </>
            )
            : (
              <>
                <p>Personal calendar only</p>
                {button('Connect Google Calendar', 'start')}
              </>
            )}
        </div>
      </Sheet>
    </>
  )
}
