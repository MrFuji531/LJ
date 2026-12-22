import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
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
import { syncClock } from './lib/clock'
import { flushOutbox } from './lib/collection'
import { syncSharedKey } from './lib/tmdb'

import { calendarAccess,calendarRequest } from './lib/calendar/api'
const CalendarTab = lazy(() => import('./tabs/Calendar').then(m => ({ default: m.CalendarTab })))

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
  const [connectionsOpen, setConnectionsOpen] = useState(false)
  const exchanging=useRef(false)
  const landed = useRef('')
  const whoKey = 'who' in session.state ? session.state.who : ''
  const calendarAvailable = calendarState.available && calendarState.who === whoKey && session.state.kind === 'ready'
  const visibleTab = tab === 'calendar' && !calendarAvailable ? 'positions' : tab

  useEffect(() => {
    if (session.state.kind !== 'ready') {
      landed.current = ''
      return
    }
    let active = true
    const check = async () => {
      const access = await calendarAccess()
      if (!active) return
      const params=new URLSearchParams(location.search)
      if(access.available && params.has('state') && (params.has('code')||params.has('error'))){
        if(exchanging.current)return
        exchanging.current=true
        let status='failed'
        try{
          if(params.has('code')){
            await calendarRequest('finish',{state:params.get('state'),code:params.get('code')})
            status='choose'
          }
        }catch{ /* The connection sheet offers a fresh sign-in. */ }
        history.replaceState(null,'',location.pathname+'?calendar='+status)
        exchanging.current=false
        if(!active)return
      }
      setCalendarState({ ...access, who: whoKey })
      // The server allows James now and Lee when the scheduled release begins.
      if (access.available && landed.current !== whoKey) {
        landed.current = whoKey
        setTab('calendar')
      }
    }
    void check()
    const timer = window.setInterval(() => { if (!document.hidden) void check() }, 15000)
    document.addEventListener('visibilitychange', check)
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', check) }
  }, [session.state.kind, whoKey])

  const changeTab = useCallback((next: TabId) => {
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

  if (session.state.kind === 'booting') {
    return (
      <div className="splash">
        <Logo size={62} animate />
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
            {visibleTab === 'calendar' && <Suspense fallback={<p>Loading calendar…</p>}><CalendarTab me={me} connectionsOpen={connectionsOpen} onCloseConnections={() => setConnectionsOpen(false)} /></Suspense>}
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
            me={me}
            onOpenCalendars={calendarAvailable ? () => { changeTab('calendar'); setConnectionsOpen(true) } : undefined}
          />
        </div>
      </ConfirmHost>
    </ToastHost>
  )
}
