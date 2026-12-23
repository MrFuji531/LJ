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
        if(opts.method==='POST') keyRow=JSON.parse(opts.body)
        if(opts.method==='DELETE') keyRow=null
        return Response.json(keyRow&&u.searchParams.get('digest')==='eq.'+keyRow.digest?[keyRow]:[])
      case 'lj_calendar_events':return Response.json([{id:'1',title:'Lunch',location:'private',created_by:'lee',start_local:today()+'T12:00:00',end_local:today()+'T13:00:00',repeat:{frequency:'weekly'}}])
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
    const next=await (await pair()).json()
    assert.equal((await view(key)).status,403)
    await run({action:'revoke'})
    assert.equal((await view(next.key)).status,403)
    email='lee@lj.app'
    released=true
    const lee=await (await pair()).json()
    assert.equal((await view(lee.key)).status,200)
    released=false
    assert.equal((await view(lee.key)).status,403)
  }finally{globalThis.fetch=oldFetch;Deno.serve=oldServe}
})
