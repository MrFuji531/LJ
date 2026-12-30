import assert from 'node:assert/strict'
import {
  apple,
  appleURL,
  graphCopies,
  ics,
  outlook,
  seal,
  unseal,
} from '../supabase/functions/calendar-google-callback/providers.mjs'
import {
  desired,
  payload,
} from '../supabase/functions/calendar-google-callback/events.mjs'
import { DateTime } from 'npm:luxon@3.7.2'
const from = DateTime.fromISO('2026-12-01', { zone: 'Australia/Melbourne' })
const event = {
  title: 'Show, 🎭; opening',
  location: 'City',
  id: 'x',
  version: 1,
  start_local: '2026-12-25T20:00:00',
  end_local: '2026-12-25T21:00:00',
  repeat: { frequency: 'weekly', count: 3 },
}
const body = payload(event)
const mock = async (fn, run) => {
  const old = globalThis.fetch
  try {
    globalThis.fetch = fn
    await run()
  } finally {
    globalThis.fetch = old
  }
}
Deno.test('Outlook repeats honour moved and cancelled occurrences across years', () => {
  const edits = [{
    ...event,
    event_id: 'x',
    original_start: event.start_local,
    start_local: '2026-12-26T11:00:00',
    end_local: '2026-12-26T12:00:00',
  }, { event_id: 'x', original_start: '2027-01-01T20:00:00', cancelled: true }]
  const copies = graphCopies([event], edits, from)
  assert.equal(copies.size, 2)
  assert.equal(
    copies.get('x/' + event.start_local).body.start.dateTime,
    edits[0].start_local,
  )
  assert.equal(copies.get('x/2027-01-08T20:00:00').body.recurrence, undefined)
})
Deno.test('Outlook calendars, create/edit/delete', async () => {
  const methods = []
  await mock(async (url, o) => {
    methods.push(o.method)
    if (url.includes('calendars?')) {
      return Response.json({
        value: [{ id: 'c', name: 'Home', canEdit: true }],
      })
    }
    if (o.method === 'DELETE') return new Response(null, { status: 204 })
    const data = JSON.parse(o.body)
    assert.equal(data.start.timeZone, 'AUS Eastern Standard Time')
    if (o.method === 'POST') assert.equal(data.transactionId, 'lj-test')
    return Response.json({ id: 'saved' })
  }, async () => {
    const graph = outlook('test')
    assert.equal((await graph.calendars())[0].write, true)
    const item = { remote: 'test' }
    item.external_id = await graph.write('c', item, body)
    assert.equal(item.external_id, 'saved')
    await graph.write('c', item, body)
    await graph.write('c', item, null)
    assert.deepEqual(methods, ['GET', 'POST', 'PATCH', 'DELETE'])
  })
})
Deno.test('iCloud calendar discovery, create/edit/delete', async () => {
  const methods = []
  await mock(async (url, o) => {
    methods.push(o.method)
    const wrap = (p) =>
      new Response(
        '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:response><d:href>/cal/</d:href><d:propstat><d:prop>' +
          p +
          '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>',
        { status: 207 },
      )
    if (o.method === 'PROPFIND') {
      return wrap(
        [
          '',
          '<d:current-user-principal><d:href>/me/</d:href></d:current-user-principal>',
          '<c:calendar-home-set><d:href>https://p01-caldav.icloud.com/calendars/</d:href></c:calendar-home-set>',
          '<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Home</d:displayname><d:current-user-privilege-set><d:privilege><d:write/></d:privilege></d:current-user-privilege-set>',
        ][methods.length],
      )
    }
    if (o.method === 'PUT') assert.match(o.body, /RRULE:FREQ=WEEKLY;COUNT=3/)
    return new Response(null, { status: 204 })
  }, async () => {
    const client = apple(
      JSON.stringify({ email: 'fake@example.com', password: 'fixture' }),
    )
    const [c] = await client.calendars()
    assert.equal(c.write, true)
    assert.equal(c.id, 'https://p01-caldav.icloud.com/cal/')
    for (const data of [body, body, null]) {
      await client.write(c.id, { remote: 'test' }, data, 2)
    }
    assert.deepEqual(methods.slice(-3), ['PUT', 'PUT', 'DELETE'])
  })
})
Deno.test('iCloud preserves all-day dates and rejects unrelated hosts', () => {
  const day = payload({ ...event, all_day: true })
  assert.match(ics(day, 'a', 1), /DTSTART;VALUE=DATE:20261225/)
  assert.throws(() => appleURL('https://caldav.icloud.com.example.org/'))
  assert.throws(() => appleURL('http://caldav.icloud.com/'))
})
Deno.test('Google and Apple share recurrence exclusions', () => {
  const map = desired([event], [{
    event_id: 'x',
    original_start: event.start_local,
    cancelled: true,
  }])
  assert.match(
    ics(map.get('x').body, 'a', 1),
    /EXDATE;TZID=Australia\/Melbourne:20261225T200000/,
  )
})
Deno.test('encrypted credentials only decrypt for their owner', async () => {
  Deno.env.set('LJ_CALENDAR_KEY', btoa('a'.repeat(32)))
  const ciphertext = await seal('example', 'james')
  assert.equal(await unseal(ciphertext, 'james', 'icloud'), 'example')
  await assert.rejects(unseal(ciphertext, 'lee', 'icloud'))
})

import {personal} from '../supabase/functions/calendar-google-callback/personal.mjs'
Deno.test('primary import excludes past entries, LJ copies and cancelled occurrences',()=>{
 const base={start:{date:'2027-01-05'},end:{date:'2027-01-06'},summary:'Trip'}
 const rows=personal([{...base,id:'a'},{...base,id:'copy',extendedProperties:{private:{ljCalendar:'1'}}},
 {...base,id:'past',start:{date:'2027-01-03'}},{...base,id:'b',recurrence:['RRULE:FREQ=WEEKLY']},
 {id:'skip',recurringEventId:'b',status:'cancelled',originalStartTime:{date:'2027-01-12'}}],'2027-01-05')
 assert.deepEqual(rows.map(r=>r.remote),['a','b'])
 assert.deepEqual(rows[1].repeat.excluded,['2027-01-12T00:00:00'])
})
