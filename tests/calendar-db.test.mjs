import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const james='00000000-0000-4000-a000-000000000001', lee='00000000-0000-4000-a000-000000000002', stranger='00000000-0000-4000-a000-000000000003'
const id='10000000-0000-4000-a000-000000000001'
const fields={title:'Dinner',location:'',start_local:'2026-12-25T19:00:00',end_local:'2026-12-25T21:00:00',all_day:false,repeat:{frequency:'weekly',count:4,until:null},created_by:'lee'}

test('calendar database permissions, release gate and atomic writes', async t => {
  const db=new PGlite()
  await db.exec(`create role anon; create role authenticated;
    create schema auth; create table auth.users(id uuid primary key,email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.user',true),'')::uuid $$;
    insert into auth.users values('${james}','james@lj.app'),('${lee}','lee@lj.app'),('${stranger}','someone@example.com');`)
  await db.exec(await readFile(new URL('../supabase/migrations/0011_calendar.sql',import.meta.url),'utf8'))
  const as = async who => { await db.exec('reset role'); await db.query("select set_config('request.user',$1,false)",[who]); await db.exec('set role authenticated') }
  const access=async()=> (await db.query('select public.lj_calendar_access() as v')).rows[0].v
  const save=async(version=null,occurrence=null,payload=fields)=>db.query('select public.lj_calendar_save($1,$2,$3,$4)',[id,version,occurrence,JSON.stringify(payload)])
  const del=async(version,occurrence=null)=>db.query('select public.lj_calendar_delete($1,$2,$3)',[id,version,occurrence])
  await t.test('James preview, Lee hidden, other users excluded',async()=>{
    await as(james); assert.deepEqual(await access(),{available:true,released:false})
    await as(lee); assert.deepEqual(await access(),{available:false,released:false}); await assert.rejects(save(),/unavailable/)
    await as(stranger); assert.equal((await access()).available,false)
  })
  await t.test('creator comes from authenticated identity and direct writes denied',async()=>{
    await as(james); await save(); await save() // Safe retry after an ambiguous network response.
    assert.equal((await db.query('select count(*)::int as n from public.lj_calendar_events')).rows[0].n,1)
    assert.equal((await db.query('select created_by from public.lj_calendar_events')).rows[0].created_by,'james')
    await assert.rejects(db.exec("update public.lj_calendar_events set created_by='lee'"),/permission denied/)
    await as(lee); assert.equal((await db.query('select * from public.lj_calendar_events')).rows.length,0)
  })
  await t.test('server release threshold and enabled flag both required',async()=>{
    await db.exec('reset role'); await db.exec("update public.lj_calendar_release set enabled=true,release_at=now()+interval '1 hour'")
    await as(lee); assert.equal((await access()).available,false)
    await db.exec('reset role'); await db.exec("update public.lj_calendar_release set release_at=now()-interval '1 second'")
    await as(lee); assert.deepEqual(await access(),{available:true,released:true})
    await as(stranger); assert.deepEqual(await access(),{available:false,released:false})
  })
  await t.test('either partner can edit; stale versions rejected; author unchanged',async()=>{
    await as(lee); await save(1,null,{...fields,title:'Dinner updated'})
    await assert.rejects(save(1),/changed/)
    const row=(await db.query('select * from public.lj_calendar_events')).rows[0]
    assert.equal(row.version,2);assert.equal(row.created_by,'james')
  })
  await t.test('cancel one, restore one, then update series atomically clears exceptions',async()=>{
    await del(2,'2027-01-01T19:00:00')
    assert.equal((await db.query('select cancelled from public.lj_calendar_exceptions')).rows[0].cancelled,true)
    await save(3,'2027-01-01T19:00:00',{...fields,start_local:'2027-01-02T19:00:00',end_local:'2027-01-02T21:00:00'})
    assert.equal((await db.query('select cancelled from public.lj_calendar_exceptions')).rows[0].cancelled,false)
    await save(4)
    assert.equal((await db.query('select * from public.lj_calendar_exceptions')).rows.length,0)
  })
  await t.test('invalid recurrence and daylight-saving gap rejected without mutation',async()=>{
    await assert.rejects(save(5,null,{...fields,repeat:{frequency:'daily',count:1000,until:null}}),/Invalid repeat/)
    await assert.rejects(save(5,null,{...fields,start_local:'2027-10-03T02:30:00',end_local:'2027-10-03T04:00:00'}),/daylight-saving/)
    assert.equal((await db.query('select version from public.lj_calendar_events')).rows[0].version,5)
  })
  await t.test('whole-series deletion removes dependent exception records',async()=>{
    await del(5,'2027-01-01T19:00:00');await del(6)
    assert.equal((await db.query('select * from public.lj_calendar_events')).rows.length,0)
    assert.equal((await db.query('select * from public.lj_calendar_exceptions')).rows.length,0)
  })
  await db.close()
})
