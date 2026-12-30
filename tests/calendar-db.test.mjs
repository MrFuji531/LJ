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
  await db.exec('create role service_role')
  for(const name of ['0014_today','0015_widget_day']) await db.exec(await readFile(new URL('../supabase/migrations/'+name+'.sql',import.meta.url),'utf8'))
  const arrival=async()=> (await db.query('select public.lj_widget_arrival() as v')).rows[0].v
  const as = async who => { await db.exec('reset role'); await db.query("select set_config('request.user',$1,false)",[who]); await db.exec('set role authenticated') }
  const access=async()=> (await db.query('select public.lj_calendar_access() as v')).rows[0].v
  const save=async(version=null,occurrence=null,payload=fields)=>db.query('select public.lj_calendar_save($1,$2,$3,$4)',[id,version,occurrence,JSON.stringify(payload)])
  const del=async(version,occurrence=null)=>db.query('select public.lj_calendar_delete($1,$2,$3)',[id,version,occurrence])
  await t.test('widget dates are profile-specific, time-limited, gated and consumed once',async()=>{
    await db.exec("insert into lj_today_keys values ('lee','a','2026-12-26',now()+interval '90 seconds'),('james','b','2026-12-25',now()-interval '1 second')")
    await as(lee); assert.equal((await arrival()).widgetDay,undefined)
    await as(james); assert.equal((await arrival()).widgetDay,undefined)
    await db.exec("reset role;update lj_today_keys set selected_until=now()+interval '90 seconds'")
    await as(james); assert.equal((await arrival()).widgetDay,'2026-12-25')
    assert.equal((await arrival()).widgetDay,undefined)
    await db.exec('reset role;set role anon')
    await assert.rejects(arrival(),/permission denied/)
  })
  await db.exec(`reset role;
    create schema net;
    create table public.lj_cal_worker(secret uuid default gen_random_uuid());
    insert into public.lj_cal_worker default values;
    create table public.widget_requests(payload jsonb);
    create function net.http_post(url text,body jsonb,headers jsonb,timeout_milliseconds integer)
      returns void language sql as $$ insert into public.widget_requests values(body) $$;`)
  await db.exec(await readFile(new URL('../supabase/migrations/0016_widget_refresh.sql',import.meta.url),'utf8'))
  await db.exec("update lj_today_keys set android_token='fixture' where person='james'")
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
    assert.equal((await arrival()).widgetDay,'2026-12-26')
    assert.equal((await arrival()).widgetDay,undefined)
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
  await t.test('one content-free signal per committed change including repeats and deletes',async()=>{
    await db.exec('reset role')
    const requests=(await db.query('select payload from widget_requests')).rows
    assert.equal(requests.length,7)
    for(const row of requests)assert.deepEqual(row.payload,{action:'refreshWidgets'})
  })
  await db.exec(`create table lj_cal_tokens(person text, generation uuid,token text);
    create table lj_titles(id text,kind text,title text);
    create table lj_todos(id text,text text);`)
  await db.exec(await readFile(new URL('../supabase/migrations/0017_personal.sql',import.meta.url),'utf8'))
  await t.test('only new entries trigger partner alerts and only the other person can join or leave',async()=>{
    await db.exec(`truncate widget_requests;
    insert into lj_devices values('sample','lee','{}','{movies,shows,calendar,todo}');
    grant insert,update,select on lj_titles,lj_todos to authenticated`)
    await as(james);await save()
    await db.exec("insert into lj_titles values ('1','tv','Show'),('2','movie','Film'); update lj_titles set title='Updated';insert into lj_todos values('3','Task')")
    const attend=value=>db.query('select lj_attend($1,$2)',[id,value])
    await assert.rejects(attend(true),/Unavailable/)
    await as(lee);await attend(true)
    assert.equal((await db.query('select together from lj_calendar_events')).rows[0].together,true)
    await attend(false)
    assert.equal((await db.query('select together from lj_calendar_events')).rows[0].together,false)
    await db.exec('reset role')
    const requests=(await db.query("select payload from widget_requests where payload->>'recipient'='lee'")).rows
    assert.deepEqual(requests.map(r=>r.payload.tab),['calendar','shows','movies','todo'])
  })
  await t.test('Google import is isolated, idempotent, quiet and handles deletion',async()=>{
    await db.exec(`insert into lj_cal_tokens values ('james','${id}','sample','2027-01-01',now());truncate widget_requests;`)
    const apply=items=>db.query("select lj_import_google('james',$1,$2,'2027-01-01')",[id,JSON.stringify(items)])
    const item={...fields,remote:'a'}
    await apply([item]);await apply([item])
    assert.equal((await db.query('select * from lj_google_events')).rows.length,1)
    assert.equal((await db.query('select * from widget_requests')).rows.length,1)
    await apply([])
    assert.equal((await db.query('select * from lj_google_events')).rows.length,0)
    assert.equal((await db.query('select * from lj_calendar_events')).rows.length,1)
  })
  await db.close()
})
