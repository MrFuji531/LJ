import { weekly } from './week.ts'
import { createClient } from 'npm:@supabase/supabase-js@2.112.2'
import { local, occurrences, today, wall } from '../../../src/lib/calendar/model.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {auth:{persistSession:false}})
const headers = {'Access-Control-Allow-Origin':'https://mrfuji531.github.io', 'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info', 'Cache-Control':'no-store'}
const send = (body: unknown, status = 200) => Response.json(body,{headers,status})
async function digest(key:string) {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))),n=>n.toString(16).padStart(2,'0')).join('')
}
async function rows(table:string, column:string) {
  const result = []
  for (;;) {
    let q = db.from(table).select('*').order(column)
    if(column==='event_id') q=q.order('original_start')
    const {data,error}=await q.range(result.length,result.length+499)
    if(error) throw error
    result.push(...data)
    if(data.length<500) return result
  }
}
Deno.serve(async req=>{
  if(req.method==='OPTIONS') return new Response(null,{headers})
  if(req.method!=='POST') return send({},405)
  try {
    const {action,key,selectedDay}=await req.json()
    const keys=()=>db.from('lj_today_keys')
    let person:string | undefined
    if(action==='today'||action==='week'||action==='selectDay'){
      if(typeof key!=='string'||key.length!==36) return send({},403)
      const {data,error}=await keys().select('person').eq('digest',await digest(key)).maybeSingle()
      if(error) throw error
      person=data?.person
    } else {
      const {data:{user}}=await db.auth.getUser((req.headers.get('Authorization')||'').replace(/^Bearer /,''))
      if(user?.email==='james@lj.app') person='james'
      if(user?.email==='lee@lj.app') person='lee'
    }
    if(person==='lee'){
      const {data,error}=await db.from('lj_calendar_release').select('*').single()
      if(error||!data.enabled||!(Date.parse(data.release_at)<=Date.now())) return send({},403)
    } else if(person!=='james') return send({},403)
    if(action==='selectDay'){
      if(typeof selectedDay!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(selectedDay)) return send({},400)
      const chosen=local(selectedDay)
      const now=local(today())
      if(!chosen.isValid || selectedDay<'2026-12-01' || Math.abs(chosen.diff(now,'days').days)>7) return send({},400)
      const {data,error}=await keys().update({
        selected_day:selectedDay,selected_until:new Date(Date.now()+90000).toISOString()
      }).eq('person',person).eq('digest',await digest(key)).select('person').maybeSingle()
      if(error) throw error
      return data ? send({ok:true}) : send({},403)
    }
    if(action==='pair'){
      const secret=crypto.randomUUID()
      const {error}=await keys().upsert({person,digest:await digest(secret),selected_day:null,selected_until:null})
      if(error) throw error
      return send({key:secret})
    }
    if(action==='revoke'){
      const {error}=await keys().delete().eq('person',person)
      if(error) throw error
      return send({ok:true})
    }
    if(action!=='today'&&action!=='week') return send({},400)
    const day=today(), start=wall(day)
    const [events,exceptions]=await Promise.all([rows('lj_calendar_events','id'),rows('lj_calendar_exceptions','event_id')])
    if(action==='week') return send(weekly(events,exceptions))
    const plans=occurrences(events,exceptions,day,start.plus({days:1}).toISODate()!)
    return send({day,date:local(day).setLocale('en-AU').toFormat('ccc, d LLL'),count:plans.length,
      items:plans.slice(0,3).map(e=>({title:e.title,owner:e.event.created_by==='lee'?'Lee':'James',
        time:e.all_day?'All day':wall(e.start_local)<start?'Ongoing':local(e.start_local).toFormat('h:mm a').toLowerCase()}))})
  } catch {return send({},503)}
})
