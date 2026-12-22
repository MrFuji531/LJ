import { useEffect, useState } from 'react'
import { Sheet } from '../components/ui'
import { calendarRequest } from '../lib/calendar/api'

type Options = {
  calendars: { id: string; name: string; write: boolean }[]
  sources: string[]
  destination: string | null
}
export function CalendarConnections(
  { open, onClose, connected, pending, reload, preview, provider, outlook }: {
    open: boolean
    onClose: () => void
    connected: boolean
    pending: boolean
    reload: () => void
    preview: boolean
    provider?: string
    outlook: boolean
  },
) {
  const [options, setOptions] = useState<Options | null>(null)
  const [apple, setApple] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    setOptions(null)
    setApple(false)
    if (open && (connected || pending)) {
      calendarRequest<Options>('options').then((data) => {
        if (active) setOptions(data)
      }).catch(() => {
        if (active) setError('Couldn’t load your calendars. Try reconnecting.')
      })
    }
    return () => {
      active = false
    }
  }, [open, connected, pending])
  async function act(action: string, providerName = 'google', form?: FormData) {
    if (preview || busy) return
    if (
      action === 'disconnect' &&
      !window.confirm(
        'Stop syncing and remove your shared events from this app? Copies already sent to your calendar will remain there.',
      )
    ) return
    setBusy(true)
    setError('')
    try {
      const result = await calendarRequest<{ url?: string }>(action, {
        provider: providerName,
        email: form?.get('email')?.toString().trim(),
        password: form?.get('password')?.toString().trim(),
        sources: options?.sources,
        destination: options?.destination,
      })
      if (action === 'start' && result.url) {
        window.location.assign(result.url)
        return
      }
      if (action === 'icloud') {
        setApple(false)
        reload()
        return
      }
      reload()
      onClose()
    } catch {
      setError(
        action === 'icloud'
          ? 'Check your Apple Account email and app-specific password. Make sure iCloud Calendar is enabled.'
          : 'Could not update your connection. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={connected ? 'Calendars' : 'Connect your calendar'}
    >
      <div className='cal-detail'>
        {error && <p role='alert'>{error}</p>}
        {options && (
          <>
            <strong>Share with each other</strong>
            <p className='cal-sync-note'>
              Both of you will see names, times and locations from the calendars
              you tick, including private events. Edit these in their original
              calendar.
            </p>
            {options.calendars.map((c) => (
              <label className='cal-provider' key={c.id}>
                <input
                  type='checkbox'
                  checked={options.sources.includes(c.id)}
                  onChange={(e) =>
                    setOptions({
                      ...options,
                      sources: e.target.checked
                        ? [...options.sources, c.id]
                        : options.sources.filter((id) =>
                          id !== c.id
                        ),
                    })}
                />
                {c.name}
              </label>
            ))}
            <label className='cal-provider'>
              Save app events to
              <select
                style={{ maxWidth: '60%' }}
                value={options.destination || ''}
                disabled={connected}
                onChange={(e) =>
                  setOptions({ ...options, destination: e.target.value })}
              >
                <option value=''>Choose calendar</option>
                {options.calendars.filter((c) => c.write).map((c) => (
                  <option value={c.id} key={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <p className='cal-sync-note'>
              All events created in Our Calendar will be copied here. Choose a
              personal calendar to keep them private. Disconnect before changing
              destination.
            </p>
            <button
              className='btn btn-accent btn-block'
              disabled={busy ||
                !options.calendars.some((c) =>
                  c.write && c.id === options.destination
                )}
              onClick={() => void act('save')}
            >
              Save calendars
            </button>
          </>
        )}
        {!connected && !pending && !apple && (
          <>
            <p className='cal-sync-note'>
              Choose the account your phone uses for events.
            </p>
            <button
              className='btn btn-accent btn-block'
              disabled={busy || preview}
              onClick={() => void act('start')}
            >
              Google Calendar
            </button>
            <button
              className='btn btn-quiet btn-block'
              disabled={busy || preview}
              onClick={() => setApple(true)}
            >
              Apple iCloud
            </button>
            <button
              className='btn btn-quiet btn-block'
              disabled={!outlook || busy || preview}
              onClick={() => void act('start', 'outlook')}
            >
              Outlook{!outlook ? ' · Setup pending' : ''}
            </button>
          </>
        )}
        {apple && (
          <form
            className='cal-apple'
            onSubmit={(e) => {
              e.preventDefault()
              void act('icloud', 'icloud', new FormData(e.currentTarget))
            }}
          >
            <p>
              Use an{' '}
              <a
                href='https://account.apple.com/'
                rel='noreferrer'
                target='_blank'
              >
                Apple app-specific password
              </a>{' '}
              from Sign-In and Security. Never enter your regular Apple
              password.
            </p>
            <label>
              Apple Account email<input
                type='email'
                name='email'
                autoComplete='off'
                required
              />
            </label>
            <label>
              App-specific password<input
                type='password'
                placeholder='xxxx-xxxx-xxxx-xxxx'
                name='password'
                required
                autoComplete='off'
                pattern='([a-zA-Z]{4}-){3}[a-zA-Z]{4}'
              />
            </label>
            <p className='cal-sync-note'>
              LJ stores this credential encrypted on the server to sync iCloud.
              Disconnect to remove it.
            </p>
            <button className='btn btn-accent btn-block' disabled={busy}>
              {busy ? 'Connecting…' : 'Connect iCloud'}
            </button>
            <button
              type='button'
              className='btn btn-quiet btn-block'
              onClick={() => setApple(false)}
              disabled={busy}
            >
              Back
            </button>
          </form>
        )}
        {(connected || pending) && error && provider !== 'icloud' && (
          <button
            className='btn btn-quiet btn-block'
            disabled={busy}
            onClick={() => void act('start', provider)}
          >
            Reconnect
          </button>
        )}
        {(connected || pending) && (
          <button
            className='btn btn-quiet btn-block'
            disabled={busy}
            onClick={() => void act('disconnect')}
          >
            Disconnect
          </button>
        )}
      </div>
    </Sheet>
  )
}
