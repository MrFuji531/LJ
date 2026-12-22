import assert from 'node:assert/strict'
import {
  apple,
  appleURL,
  graphCopies,
  ics,
  outlook,
  parseICS,
  seal,
  unseal,
} from '../supabase/functions/calendar-google-callback/providers.mjs'
import {
  desired,
  imported,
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
Deno.test('Outlook calendars, pagination, import and create/edit/delete', async () => {
  const methods = []
  await mock(async (url, o) => {
    methods.push(o.method)
    if (url.includes('calendars?')) {
      return Response.json({
        value: [{ id: 'c', name: 'Home', canEdit: true }],
      })
    }
    if (url.includes('calendarView')) {
      return Response.json({
        value: [{ transactionId: 'lj-copy' }],
        '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/next',
      })
    }
    if (url.endsWith('next')) {
      return Response.json({
        value: [{
          id: 'm',
          subject: 'Away',
          isAllDay: true,
          start: { dateTime: '2026-12-25T00:00:00' },
          end: { dateTime: '2026-12-26T00:00:00' },
        }],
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
    const rows = await graph.events('c', from)
    assert.equal(rows.length, 1)
    assert.equal(rows[0].start.date, '2026-12-25')
    const item = { remote: 'test' }
    item.external_id = await graph.write('c', item, body)
    assert.equal(item.external_id, 'saved')
    await graph.write('c', item, body)
    await graph.write('c', item, null)
    assert.deepEqual(methods, ['GET', 'GET', 'GET', 'POST', 'PATCH', 'DELETE'])
  })
})
Deno.test('iCloud calendar discovery, expanded report, create/edit/delete', async () => {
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
    if (o.method === 'REPORT') {
      assert.match(o.body, /c:expand/)
      return wrap(
        '<c:calendar-data>' +
          ics(body, 'test', 1).replace('@lj-calendar', '@other') +
          '</c:calendar-data>',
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
    const [e] = await client.events(c.id, from)
    assert.equal(e.summary, event.title)
    assert.equal(e.start.dateTime, '2026-12-25T20:00:00.000+11:00')
    for (const data of [body, body, null]) {
      await client.write(c.id, { remote: 'test' }, data, 2)
    }
    assert.deepEqual(methods.slice(-3), ['PUT', 'PUT', 'DELETE'])
  })
})
Deno.test('iCloud filters copies, preserves all-day dates and rejects unrelated hosts', () => {
  assert.deepEqual(parseICS(ics(body, 'test', 1)), [])
  const day = payload({ ...event, all_day: true })
  assert.equal(
    parseICS(ics(day, 'a', 1).replace('@lj-calendar', '@other'))[0].start.date,
    '2026-12-25',
  )
  assert.throws(() => appleURL('https://caldav.icloud.com.example.org/'))
  assert.throws(() => appleURL('http://caldav.icloud.com/'))
})
Deno.test('Google and Apple share recurrence exclusions and suppress app copies', () => {
  const map = desired([event], [{
    event_id: 'x',
    original_start: event.start_local,
    cancelled: true,
  }])
  assert.match(
    ics(map.get('x').body, 'a', 1),
    /EXDATE;TZID=Australia\/Melbourne:20261225T200000/,
  )
  assert.equal(imported(body, 'james'), null)
})
Deno.test('encrypted credentials only decrypt for their owner', async () => {
  Deno.env.set('LJ_CALENDAR_KEY', btoa('a'.repeat(32)))
  const ciphertext = await seal('example', 'james')
  assert.equal(await unseal(ciphertext, 'james', 'icloud'), 'example')
  await assert.rejects(unseal(ciphertext, 'lee', 'icloud'))
})
