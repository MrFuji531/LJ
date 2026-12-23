import {test} from 'node:test'
import assert from 'node:assert/strict'
import {desired,payload} from '../supabase/functions/calendar-google-callback/events.mjs'
const event={id:'1',version:3,title:'Dinner',location:'Cafe',start_local:'2026-12-25T19:00:00',end_local:'2026-12-25T21:00:00',repeat:{frequency:'fortnightly',count:6}}
test('recurrence, exclusions and edited copies',()=>{
 const changes=[{...event,repeat:undefined,event_id:'1',original_start:event.start_local,title:'Changed'},{event_id:'1',original_start:'2027-01-08T19:00:00',cancelled:true}]
 const copies=desired([event],changes)
 assert.equal(copies.size,2)
 assert.deepEqual(copies.get('1').body.recurrence,['RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=6','EXDATE;TZID=Australia/Melbourne:20261225T190000,20270108T190000'])
 assert.equal(copies.get('1/'+event.start_local).body.summary,'Changed')
 assert.equal(desired([],changes).size,0)
})
test('all-day copies use exclusive end dates and omit private fields',()=>{
 const copy=payload({...event,all_day:true,end_local:'2026-12-26T00:00:00',description:'private'})
 assert.deepEqual(copy.start,{date:'2026-12-25'})
 assert.deepEqual(copy.end,{date:'2026-12-26'})
 assert.equal(copy.description,undefined)
})
