import { test } from 'node:test'
import assert from 'node:assert/strict'
import { occurrences, validateEvent, local, type CalendarEvent, type Exception } from '../src/lib/calendar/model.ts'

const event = (changes: Partial<CalendarEvent> = {}): CalendarEvent => ({ id:'one', created_by:'james', title:'Dinner', location:'', all_day:false, start_local:'2026-12-25T19:00:00', end_local:'2026-12-25T21:00:00', repeat:{ frequency:'weekly', until:null, count:null }, version:1, ...changes })
test('weekly Melbourne wall time survives daylight saving', () => {
  const e = event({ start_local:'2027-03-28T19:00:00',end_local:'2027-03-28T21:00:00' })
  const rows = occurrences([e], [], '2027-03-01', '2027-05-01')
  assert.equal(rows[1].start_local,'2027-04-04T19:00:00')
  assert.equal(local(rows[0].start_local).toUTC().hour,8)
  assert.equal(local(rows[1].start_local).toUTC().hour,9)
})
test('monthly 31st skips short months, including count', () => {
  const e = event({start_local:'2026-12-31T19:00:00',end_local:'2026-12-31T21:00:00',repeat:{frequency:'monthly',count:3,until:null}})
  assert.deepEqual(occurrences([e],[],'2026-12-01','2027-06-01').map(x=>x.start_local.slice(0,10)), ['2026-12-31','2027-01-31','2027-03-31'])
})
test('yearly leap day skips non-leap years', () => {
  const e=event({start_local:'2028-02-29T19:00:00',end_local:'2028-02-29T21:00:00',repeat:{frequency:'yearly',count:2,until:null}})
  assert.deepEqual(occurrences([e],[],'2028-01-01','2033-01-01').map(x=>x.start_local.slice(0,10)),['2028-02-29','2032-02-29'])
})
test('repeat-until includes the last date', () => {
  const e=event({repeat:{frequency:'weekly',count:null,until:'2027-01-08'}})
  assert.equal(occurrences([e],[],'2026-12-01','2027-02-01').length,3)
})
test('weekdays and fortnightly expand correctly', () => {
  const e=event({repeat:{frequency:'weekdays',count:3,until:null}})
  assert.deepEqual(occurrences([e],[],'2026-12-01','2027-01-01').map(x=>x.start_local.slice(0,10)), ['2026-12-25','2026-12-28','2026-12-29'])
  e.repeat={frequency:'fortnightly',count:2,until:null}
  assert.deepEqual(occurrences([e],[],'2026-12-01','2027-02-01').map(x=>x.start_local.slice(0,10)), ['2026-12-25','2027-01-08'])
})
test('moved exception is visible in new month only and preserves creator', () => {
  const e=event({repeat:{frequency:'weekly',count:1,until:null}})
  const edit:Exception={...e,event_id:e.id,original_start:e.start_local,start_local:'2027-02-02T19:00:00',end_local:'2027-02-02T21:00:00',cancelled:false}
  assert.equal(occurrences([e],[edit],'2026-12-01','2027-01-01').length,0)
  const rows=occurrences([e],[edit],'2027-02-01','2027-03-01')
  assert.equal(rows.length,1); assert.equal(rows[0].event.created_by,'james')
})
test('cancelled occurrence leaves the rest of the series', () => {
  const e=event({repeat:{frequency:'weekly',count:3,until:null}})
  const edit:Exception={...e,event_id:e.id,original_start:'2027-01-01T19:00:00',cancelled:true}
  assert.deepEqual(occurrences([e],[edit],'2026-12-01','2027-02-01').map(x=>x.start_local.slice(0,10)), ['2026-12-25','2027-01-08'])
})
test('all-day end is exclusive; overlapping multi-day events appear in next month', () => {
  const e=event({all_day:true,start_local:'2026-12-31T00:00:00',end_local:'2027-01-02T00:00:00',repeat:{frequency:'none',until:null,count:null}})
  assert.equal(occurrences([e],[],'2027-01-01','2027-01-02').length,1)
  assert.equal(occurrences([e],[],'2027-01-02','2027-01-03').length,0)
})
test('invalid dates, missing spring-forward hour and inverted duration rejected', () => {
  const e=event({start_local:'2027-10-03T02:30:00',end_local:'2027-10-03T04:00:00'})
  assert.match(validateEvent(e,e.repeat)!,/daylight-saving/)
  assert.ok(validateEvent(event({end_local:'2026-12-24T19:00:00'}),e.repeat))
  assert.ok(validateEvent(event(),{frequency:'daily',until:null,count:1.5}))
  assert.ok(validateEvent(event(),{frequency:'daily',until:'2027-02-30',count:null}))
})
test('Google series start at import cutoff, exclude changed slots and carry attendance',()=>{
 const e=event({google:true,together:true,repeat:{frequency:'none',count:null,until:null,from:'2027-01-01',rules:['RRULE:FREQ=WEEKLY;BYDAY=FR'],excluded:['2027-01-08T19:00:00']}})
 const rows=occurrences([e],[],'2026-12-01','2027-01-16')
 assert.deepEqual(rows.map(r=>r.start_local),['2027-01-01T19:00:00','2027-01-15T19:00:00'])
 assert.equal(rows[0].event.together,true)
})
