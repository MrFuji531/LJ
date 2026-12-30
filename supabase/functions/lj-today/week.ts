import { local, wall, occurrences, type CalendarEvent, type Exception } from '../../../src/lib/calendar/model.ts'

// Work in Melbourne civil time, including on a daylight-saving transition.
export function weekly(events: CalendarEvent[], edits: Exception[], now = local(new Date().toISOString())) {
  const monday = now.startOf('week')
  const switchAt = monday.plus({days:6}).set({hour:20,minute:30})
  const start = now >= switchAt ? monday.plus({days:7}) : monday
  const rollover = start.plus({days:6}).set({hour:20,minute:30})
  const preload = now.weekday === 7 && now < switchAt
  const plans = occurrences(events, edits, start.toISODate()!, start.plus({days:preload?14:7}).toISODate()!)
  function week(first: typeof now) {
    const last=first.plus({days:6})
    const label=first.toFormat(first.month===last.month?'d':'d MMM')+' – '+last.toFormat('d MMM')
    const days=Array.from({length:7},(_,i)=>{
      const day=first.plus({days:i}), iso=day.toISODate()!
      const low=wall(iso), high=low.plus({days:1})
      const list=plans.filter(e=>wall(e.start_local)<high && wall(e.end_local)>low)
      if(iso===now.toISODate()) {
        const ended=(e:typeof list[number])=>Number(local(e.end_local)<=now)
        list.sort((a,b)=>ended(a)-ended(b))
      }
      return {iso, label:day.toFormat('ccc d'), count:list.length,
        items:list.slice(0,3).map(e=>({title:e.title,owner:e.event.together?'Together':e.event.created_by==='lee'?'Lee':'James',
          time:e.all_day?'All day':wall(e.start_local)<low?'Ongoing':local(e.start_local).toFormat('h:mm a').toLowerCase()}))}
    })
    return {label,days}
  }
  return {week:week(start), rollover:rollover.toSeconds(), next:preload?week(start.plus({days:7})):undefined}
}
