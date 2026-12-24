import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'

import { ToastHost, ConfirmHost } from './components/ui'
import { Header } from './components/Header'
import { TabBar, TABS, type TabId } from './components/TabBar'
import { Gate } from './components/Gate'
import { Settings } from './components/Settings'
import { Logo } from './components/Logo'

import { PositionsTab } from './tabs/Positions'
import { CuisinesTab } from './tabs/Cuisines'
import { TitlesTab } from './tabs/Titles'
import { McuTab } from './tabs/Mcu'
import { VenuesTab } from './tabs/Venues'
import { PerformancesTab } from './tabs/Performances'
import { TodoTab } from './tabs/Todo'

import { useSession, profileOf } from './lib/session'
import { serverNow, syncClock } from './lib/clock'
import { flushOutbox } from './lib/collection'
import { syncSharedKey } from './lib/tmdb'

import { calendarAccess } from './lib/calendar/api'
import { CalendarTab } from './tabs/Calendar'
import { RELEASE_AT } from './lib/calendar/model'

const LS_TAB = 'lj.tab'

function initialTab(): TabId {
  const saved = localStorage.getItem(LS_TAB) as TabId | null
  return TABS.some((t) => t.id === saved && t.id !== 'calendar') ? (saved as TabId) : 'positions'
}

export function App() {
  const session = useSession()
  const [tab, setTab] = useState<TabId>(initialTab)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [calendarState, setCalendarState] = useState({ available: false, released: false, who: '' })
  const [retry, setRetry] = useState(0)
  const [unreachable, setUnreachable] = useState(false)
  const [widgetTarget,setWidgetTarget] = useState<{day:string; who:string} | null>(null)
  const landed = useRef('')
  const whoKey = 'who' in session.state ? session.state.who : ''
  const calendarAvailable = calendarState.available && calendarState.who === whoKey && session.state.kind === 'ready'
  const visibleTab = tab === 'calendar' && !calendarAvailable ? 'positions' : tab

  useEffect(() => {
    if (session.state.kind !== 'ready') {
      setWidgetTarget(null)
      landed.current = ''
      setUnreachable(false)
      setCalendarState({ available: false, released: false, who: '' })
      return
    }
    let active = true, sequence = 0
    let midnight: number | undefined
    const standalone = window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    let arriving = false
    const check = async (arrival = false) => {
      if (arriving || !active) return
      arriving = arrival && standalone && !document.hidden && !new URL(location.href).searchParams.has('ljDay')
      const id = ++sequence
      const access = await calendarAccess(5000, arriving)
      arriving = false
      if (!active || id !== sequence) return
      if (!access) {
        // A timeout is not a denial. Keep the last authorised screen in place.
        setUnreachable(true)
        return
      }
      setUnreachable(false)
      window.clearTimeout(midnight)
      const delay = Date.parse(RELEASE_AT) - serverNow()
      if (!access.available && whoKey === 'lee' && delay > 0 && delay < 2147483000) {
        midnight = window.setTimeout(check, delay + 50)
      }
      setCalendarState({ ...access, who: whoKey })
      if (access.available && access.widgetDay) {
        setWidgetTarget({day:access.widgetDay,who:whoKey})
        setSettingsOpen(false)
        setTab('calendar')
        window.scrollTo(0,0)
      }
      // The server allows James now and Lee when the scheduled release begins.
      if (access.available && landed.current !== whoKey) {
        landed.current = whoKey
        setTab('calendar')
      }
    }
    const resume = () => { if (!document.hidden) void check(true) }
    // Allow React to cancel a transient mount before consuming a one-use date.
    queueMicrotask(() => { if (active) void check(true) })
    const timer = window.setInterval(() => { if (!document.hidden) void check() }, 15000)
    window.addEventListener('pageshow', resume)
    window.addEventListener('online', resume)
    document.addEventListener('visibilitychange', resume)
    return () => { active = false; window.clearTimeout(midnight); window.removeEventListener('pageshow',resume); window.removeEventListener('online',resume); clearInterval(timer); document.removeEventListener('visibilitychange', resume) }
  }, [session.state.kind, whoKey, retry])

  const changeTab = useCallback((next: TabId) => {
    setWidgetTarget(null)
    setTab(next)
    localStorage.setItem(LS_TAB, next)
    // Each room starts at the top.
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
  }, [])

  useEffect(() => {
    if (session.state.kind !== 'ready') return
    void syncClock()
    void flushOutbox()
    void syncSharedKey()
  }, [session.state.kind])

  // Sheets and the FAB portal into <body>, outside the .app scope — the body
  // needs the tab attribute too or they lose the room's accent colour.
  useEffect(() => {
    document.body.dataset.tab = visibleTab
  }, [visibleTab])

  if (session.state.kind === 'booting' || (session.state.kind === 'ready' && calendarState.who !== whoKey)) {
    return (
      <div className="splash">
        <div style={{textAlign:'center'}}>
          <Logo size={62} animate />
          {unreachable && session.state.kind==='ready' && <>
            <p>Couldn’t reach LJ. Check your connection.</p>
            <button className="btn btn-quiet" onClick={()=>{setUnreachable(false); setRetry(n=>n+1)}}>Try again</button>
            <button className="btn btn-quiet" onClick={()=>{landed.current=whoKey; setCalendarState({available:false,released:false,who:whoKey})}}>Continue offline</button>
          </>}
        </div>
      </div>
    )
  }

  if (session.state.kind === 'needs-profile' || session.state.kind === 'needs-passcode') {
    return (
      <ToastHost>
        <Gate session={session} />
      </ToastHost>
    )
  }

  const who = session.state.who
  const me = profileOf(who)!

  return (
    <ToastHost>
      <ConfirmHost>
        <div className="app" data-tab={visibleTab}>
          <Header
            tab={visibleTab}
            me={me}
            localOnly={session.state.kind === 'local'}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          <main className="main" key={`${visibleTab}-${whoKey}`}>
            {visibleTab === 'calendar' && <CalendarTab me={me} target={widgetTarget?.who === whoKey ? widgetTarget : null} />}
            {visibleTab === 'positions' && <PositionsTab me={me} />}
            {visibleTab === 'cuisines' && <CuisinesTab me={me} />}
            {visibleTab === 'movies' && <TitlesTab kind="movie" me={me} />}
            {visibleTab === 'shows' && <TitlesTab kind="tv" me={me} />}
            {visibleTab === 'live' && <PerformancesTab me={me} />}
            {visibleTab === 'mcu' && <McuTab me={me} />}
            {visibleTab === 'nachos' && <VenuesTab kind="nachos" me={me} />}
            {visibleTab === 'salads' && <VenuesTab kind="salad" me={me} />}
            {visibleTab === 'todo' && <TodoTab me={me} />}
          </main>

          <TabBar tab={visibleTab} onChange={changeTab} calendarAvailable={calendarAvailable} />

          <Settings
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            session={session}
            calendarAvailable={calendarAvailable}
            me={me}
          />
        </div>
      </ConfirmHost>
    </ToastHost>
  )
}
