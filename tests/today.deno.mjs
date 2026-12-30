import assert from 'node:assert/strict'
import {today} from '../src/lib/calendar/model.ts'
Deno.test('LJ Today limits data, gates Lee and supports key replacement and removal',async()=>{
  const oldFetch=globalThis.fetch, oldServe=Deno.serve
  Deno.env.set('SUPABASE_URL','https://test.invalid')
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY','test')
  let run, email='lee@lj.app', keyRow, released=false
  Deno.serve=handler=>{run=body=>handler(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify(body)}))}
  globalThis.fetch=async(url,opts)=>{
    const u=new URL(url)
    switch(u.pathname.split('/').pop()){
      case 'user':return Response.json({email,id:'test'})
      case 'lj_calendar_release':return Response.json({enabled:released,release_at:'2020-01-01'})
      case 'lj_today_keys':
        if(opts.method==='PATCH'&&keyRow&&u.searchParams.get('digest')==='eq.'+keyRow.digest){
          Object.assign(keyRow,JSON.parse(opts.body))
          return Response.json([keyRow])
        }
        if(opts.method==='POST') keyRow=JSON.parse(opts.body)
        if(opts.method==='DELETE') keyRow=null
        return Response.json(keyRow&&u.searchParams.get('digest')==='eq.'+keyRow.digest?[keyRow]:[])
      case 'lj_calendar_events':return Response.json([{id:'1',title:'Lunch',location:'private',created_by:'lee',start_local:today()+'T12:00:00',end_local:today()+'T13:00:00',repeat:{frequency:'weekly'}}])
      case 'lj_google_events':return Response.json([])
      case 'lj_calendar_exceptions':return Response.json([])
      default:throw Error('Unexpected request')
    }
  }
  try{
    await import('../supabase/functions/lj-today/index.ts')
    const pair=()=>run({action:'pair'})
    const view=key=>run({action:'today',key})
    assert.equal((await pair()).status,403)
    email='james@lj.app'
    const {key}=await (await pair()).json()
    assert.ok(key)
    assert.notEqual(keyRow.digest,key)
    const result=await (await view(key)).json()
    assert.deepEqual(result.items,[{owner:'Lee',title:'Lunch',time:'12:00 pm'}])
    assert.equal((await run({action:'refreshWidgets'})).status,403)
    const push='fixture'.repeat(12)
    const week=await (await run({action:'week',key,push})).json()
    assert.equal(keyRow.android_token,push)
    assert.equal(JSON.stringify(week).includes(push),false)
    assert.equal(week.week.days.length,7)
    assert.deepEqual(week.week.days.flatMap(d=>d.items),result.items)
    const tap=(key,selectedDay)=>run({action:'selectDay',key,selectedDay})
    assert.equal((await tap(key,'2099-11-01')).status,400)
    assert.equal((await tap(key,today())).status,200)
    assert.equal(keyRow.selected_day,today())
    assert.ok(Date.parse(keyRow.selected_until)>Date.now())
    const next=await (await pair()).json()
    assert.equal(keyRow.selected_day,null)
    assert.equal(keyRow.android_token,null)
    assert.equal((await tap(key,today())).status,403)
    assert.equal((await view(key)).status,403)
    await run({action:'revoke'})
    assert.equal((await view(next.key)).status,403)
    email='lee@lj.app'
    released=true
    const lee=await (await pair()).json()
    assert.equal((await view(lee.key)).status,200)
    released=false
    assert.equal((await tap(lee.key,today())).status,403)
    assert.equal((await view(lee.key)).status,403)
  }finally{globalThis.fetch=oldFetch;Deno.serve=oldServe}
})

import {weekly} from '../supabase/functions/lj-today/week.ts'
import {local} from '../src/lib/calendar/model.ts'
Deno.test('Melbourne Sunday rollover across year, autumn and spring clock changes',()=>{
  for(const [sunday,monday] of [['2026-12-27','2026-12-28'],['2027-04-04','2027-04-05'],['2027-10-03','2027-10-04']]){
    const before=weekly([],[],local(sunday+'T20:29:59'))
    const after=weekly([],[],local(sunday+'T20:30:00'))
    assert.equal(before.week.days[6].iso,sunday)
    assert.equal(before.rollover,local(sunday+'T20:30:00').toSeconds())
    assert.deepEqual(before.next,after.week)
    assert.equal(after.week.days[0].iso,monday)
    assert.equal(after.week.days.length,7)
    assert.equal(after.next,undefined)
    assert.equal(weekly([],[],local(monday)).week.label,after.week.label)
  }
})
Deno.test('full counts, repeating events and next plan priority',()=>{
  const events=[8,9,10,11,15].map(h=>({id:String(h),title:String(h),created_by:'james',repeat:{frequency:'daily'},start_local:'2026-12-21T'+String(h).padStart(2,'0')+':00:00',end_local:'2026-12-21T'+String(h).padStart(2,'0')+':30:00'}))
  const result=weekly(events,[],local('2026-12-23T13:00:00'))
  assert.equal(result.week.days[2].count,5)
  assert.equal(result.week.days[2].items.length,3)
  assert.equal(result.week.days[2].items[0].title,'15')
  assert.equal(result.week.days[3].items[0].title,'8')
})
