/** Development-only interaction harness. Never loaded by the production build. */
import { useEffect, useMemo, useState } from 'react'
import { CalendarTab, type CalendarStore } from '../tabs/Calendar'
import { ConfirmHost, ToastHost } from '../components/ui'
import { Logo } from '../components/Logo'
import { TabBar } from '../components/TabBar'
import { PROFILES } from '../lib/session'
import { type CalendarEvent, type Exception, today } from '../lib/calendar/model'
import '../App.css'
import '../components/Header.css'
export default function CalendarPreview() {
  const [who,setWho]=useState<'james'|'lee'>('james')
  useEffect(()=>{document.body.dataset.tab='calendar'},[])
  const store=useMemo<CalendarStore>(()=>{
    let events:CalendarEvent[]=[
      {id:'sample-1',created_by:'lee',title:'Dinner',location:'',all_day:false,start_local:today()+'T19:00:00',end_local:today()+'T21:00:00',repeat:{frequency:'none',until:null,count:null},version:1},
      {id:'sample-2',created_by:'james',title:'Weekend walk',location:'',all_day:false,start_local:today()+'T09:00:00',end_local:today()+'T10:00:00',repeat:{frequency:'weekly',until:null,count:null},version:1},
    ]
    let exceptions:Exception[]=[]
    return {
      read:async()=>structuredClone({events,exceptions}),
      save:async(fields,id,version,occurrence)=>{
        const e=events.find(e=>e.id===id)
        if(version!==null && e?.version!==version)throw new Error('Event changed')
        if(occurrence){exceptions=exceptions.filter(x=>!(x.event_id===id&&x.original_start===occurrence));exceptions.push({...fields,event_id:id,original_start:occurrence,cancelled:false});e!.version++}
        else if(e){Object.assign(e,fields,{version:e.version+1});exceptions=exceptions.filter(x=>x.event_id!==id)}
        else events.push({...fields,id,created_by:who,version:1})
      },
      remove:async(id,version,occurrence)=>{
        const e=events.find(e=>e.id===id)
        if(e?.version!==version)throw new Error('Event changed')
        if(occurrence){exceptions=exceptions.filter(x=>!(x.event_id===id&&x.original_start===occurrence));exceptions.push({...e,event_id:id,original_start:occurrence,cancelled:true});e.version++}
        else{events=events.filter(x=>x.id!==id);exceptions=exceptions.filter(x=>x.event_id!==id)}
      },
    }
  },[who])
  return <ToastHost><ConfirmHost><div className="app" data-tab="calendar">
    <div style={{padding:8,textAlign:'center',fontSize:11,color:'var(--text-2)'}}>Local preview · Sample events · Nothing sent to phones <button onClick={()=>setWho(who==='james'?'lee':'james')}>View as {who==='james'?'Lee':'James'}</button></div>
    <header className="hd"><div className="hd-inner"><div className="hd-top"><div className="hd-brand"><Logo size={30}/><span className="hd-room">Our Calendar</span></div><span>{who==='james'?'J':'L'}</span></div></div></header>
    <main className="main"><CalendarTab key={who} me={PROFILES.find(x=>x.slug===who)!} store={store}/></main>
    <TabBar tab="calendar" calendarAvailable onChange={()=>{}}/>
  </div></ConfirmHost></ToastHost>
}
