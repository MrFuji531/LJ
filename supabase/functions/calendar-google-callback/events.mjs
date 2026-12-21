export const zone='Australia/Melbourne'
const stamp=s=>s.slice(0,19).replace(' ','T')
const compact=s=>s.replace(/[-:]/g,'')
const date=(s,all)=>all?{date:s.slice(0,10)}:{dateTime:stamp(s),timeZone:zone}
export function payload(e,edits=[],untilUTC){
  const result={summary:e.title,location:e.location,start:date(e.start_local,e.all_day),end:date(e.end_local,e.all_day),
    extendedProperties:{private:{ljCalendar:'1'}}}
  const r=e.repeat
  if(!r||r.frequency==='none')return result
  const freq={daily:'DAILY',weekdays:'DAILY;BYDAY=MO,TU,WE,TH,FR',weekly:'WEEKLY',fortnightly:'WEEKLY;INTERVAL=2',monthly:'MONTHLY',yearly:'YEARLY'}[r.frequency]
  const end=r.count?';COUNT='+Number(r.count):r.until?';UNTIL='+(e.all_day?compact(r.until):untilUTC(r.until)):''
  result.recurrence=['RRULE:FREQ='+freq+end]
  if(edits.length)result.recurrence.push((e.all_day?'EXDATE;VALUE=DATE:':'EXDATE;TZID='+zone+':')+edits.map(x=>compact(stamp(x.original_start).slice(0,e.all_day?10:19))).join(','))
  return result
}
export function desired(events,edits,untilUTC){
  const out=new Map()
  for(const e of events){
    const changes=edits.filter(x=>x.event_id===e.id)
    out.set(e.id,{version:e.version,body:payload(e,changes,untilUTC)})
    for(const x of changes)if(!x.cancelled)out.set(e.id+'/'+x.original_start,{version:e.version,body:payload(x)})
  }
  return out
}
export function imported(e,person,convert){
  if(e.status==='cancelled'||e.extendedProperties?.private?.ljCalendar==='1'||!e.start||!e.end)return null
  const time=t=>t.date?t.date+'T00:00:00':convert(t.dateTime)
  const start_local=time(e.start)
  return {id:'google/'+(e.iCalUID||e.id)+'/'+start_local,title:e.summary||'Busy',location:e.location||'',start_local,end_local:time(e.end),all_day:!!e.start.date,created_by:person,version:1,repeat:{frequency:'none',count:null,until:null}}
}
