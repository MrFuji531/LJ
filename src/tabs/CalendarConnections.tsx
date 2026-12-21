import {useEffect, useState} from 'react'
import {Sheet} from '../components/ui'
import {calendarRequest} from '../lib/calendar/api'

type Options={calendars:{id:string; name:string; write:boolean}[]; sources:string[]; destination:string|null}
export function CalendarConnections({open,onClose,connected,pending,reload,preview}:{
 open:boolean;onClose:()=>void; connected:boolean;pending:boolean;reload:()=>void;preview:boolean
}){
 const [options,setOptions]=useState<Options|null>(null)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 useEffect(()=>{
  let active=true
  setError('');setOptions(null)
  if(open&&(connected||pending)){
   calendarRequest<Options>('options').then(data=>{if(active)setOptions(data)}).catch(()=>{if(active)setError('Reconnect Google Calendar to continue.')})
  }
  return ()=>{active=false}
 },[open,connected,pending])
 async function act(action:string){
  if(preview||busy)return
  if(action==='disconnect'&&!window.confirm('Stop syncing and remove your shared Google events from this app? Copies already sent to Google will remain there.'))return
  setBusy(true);setError('')
  try{
   const result=await calendarRequest<{url?:string}>(action,{sources:options?.sources,destination:options?.destination})
   if(action==='start'&&result.url){window.location.assign(result.url);return}
   reload();onClose()
  }catch{setError('Could not update your connection. Please try again.')}
  finally{setBusy(false)}
 }
 return <Sheet open={open} onClose={onClose} title={connected?'Calendars':'Connect your calendar'}>
 <div className="cal-detail">
 {error&&<p role="alert">{error}</p>}
 {options&&<>
 <strong>Share with each other</strong>
 <p className="cal-sync-note">Both of you will see names, times and locations from the calendars you tick, including private events. Edit these in Google.</p>
 {options.calendars.map(c=><label className="cal-provider" key={c.id}><input type="checkbox" checked={options.sources.includes(c.id)} onChange={e=>setOptions({...options,sources:e.target.checked?[...options.sources,c.id]:options.sources.filter(id=>id!==c.id)})}/>{c.name}</label>)}
 <label className="cal-provider">Save app events to
 <select style={{maxWidth:'60%'}} value={options.destination||''} disabled={connected} onChange={e=>setOptions({...options,destination:e.target.value})}><option value="">Choose calendar</option>{options.calendars.filter(c=>c.write).map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select></label>
 <p className="cal-sync-note">All events created in Our Calendar will be copied here. Choose a personal calendar to keep them private. Disconnect before changing destination.</p>
 <button className="btn btn-accent btn-block" disabled={busy||!options.calendars.some(c=>c.write&&c.id===options.destination)} onClick={()=>void act('save')}>Save calendars</button></>}
 {!connected&&!pending&&<p>Choose the Google account used by your phone’s calendar. You’ll pick what to share next.</p>}
 {(!options||error)&&<button className="btn btn-accent btn-block" disabled={busy||preview} onClick={()=>void act('start')}>{preview?'Preview only':connected||pending?'Reconnect Google Calendar':'Continue with Google'}</button>}
 {(connected||pending)&&<button className="btn btn-quiet btn-block" disabled={busy} onClick={()=>void act('disconnect')}>Disconnect</button>}
 </div></Sheet>
}
