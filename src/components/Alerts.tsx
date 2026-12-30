import { useEffect, useState } from 'react'
import { sb } from '../lib/supabase'
const tabs = {
  calendar: 'Our Calendar',
  movies: 'Movies',
  shows: 'TV Shows',
  todo: 'To-Do',
}
async function call(
  action: string,
  subscription: PushSubscription | null,
  tabs?: string[],
) {
  const { data, error } = await sb()!.functions.invoke('lj-alert', {
    body: { action, subscription: subscription?.toJSON(), tabs },
  })
  if (error) throw error
  return data
}
export function Alerts() {
  const [key, setKey] = useState(''),
    [on, setOn] = useState(false),
    [selected, select] = useState(Object.keys(tabs))
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const supported = (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?:boolean}).standalone) && 'serviceWorker' in navigator && 'PushManager' in window &&
    'Notification' in window
  useEffect(() => {
    if (!supported) return
    navigator.serviceWorker.ready.then((reg) =>
      reg.pushManager.getSubscription()
    ).then((sub) => call('status', sub)).then((data) => {
      setKey(data.key)
      if (data.tabs) {
        select(data.tabs)
        setOn(true)
      }
    }).catch(() => setError('Unable to load notifications.'))
  }, [supported])
  async function save(enabled: boolean, list: string[]) {
    setBusy(true)
    setError('')
    try {
      if (
        enabled && Notification.permission !== 'granted' &&
        await Notification.requestPermission() !== 'granted'
      ) {
        setError('Allow notifications in phone settings.')
        return
      }
      const manager = (await navigator.serviceWorker.ready).pushManager
      let sub = await manager.getSubscription()
      if (enabled) {
        sub ??= await manager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        })
        await call('save', sub, list)
      } else if (sub) {
        await call('off', sub)
        await sub.unsubscribe()
      }
      setOn(enabled)
      select(list)
    } catch {
      setError('Couldn’t update notifications. Try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className='set-block'>
      <summary style={{padding:'14px 0'}}>Notifications</summary>
      {supported
        ? (
          <>
            <button
              className='btn btn-accent btn-block'
              disabled={!key || busy}
              onClick={() => void save(!on, selected)}
            >
              {on ? 'Turn off notifications' : 'Allow notifications'}
            </button>
            {Object.entries(tabs).map(([id, label]) => (
              <label key={id} className='cal-all-day'>
                {label}
                <input
                  type='checkbox'
                  disabled={busy}
                  checked={selected.includes(id)}
                  onChange={(e) => {
                    const list = e.target.checked
                      ? [...selected, id]
                      : selected.filter((t) =>
                        t !== id
                      )
                    if (on) void save(true, list)
                    else select(list)
                  }}
                />
              </label>
            ))}
          </>
        )
        : <p>Open LJ from your Home Screen to enable notifications.</p>}
      {error && <p className='cal-error'>{error}</p>}
    </details>
  )
}
