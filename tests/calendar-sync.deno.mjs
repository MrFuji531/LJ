// Run the production request handler against isolated in-memory service doubles.
// Deno needs env access for the test values, but no network permission.
import assert from 'node:assert/strict'
import { seal } from '../supabase/functions/calendar-google-callback/providers.mjs'

Deno.test('Google and iCloud sync independently, retry safely and respect Christmas access', async () => {
  const oldFetch = globalThis.fetch, oldServe = Deno.serve
  const oldEnv = {}
  for (
    const [name, value] of Object.entries({
      SUPABASE_URL: 'https://test.invalid',
      SUPABASE_SERVICE_ROLE_KEY: 'test-only',
      GOOGLE_CALENDAR_CLIENT_ID: 'test',
      GOOGLE_CALENDAR_CLIENT_SECRET: 'test',
      LJ_CALENDAR_KEY: btoa('t'.repeat(32)),
    })
  ) {
    oldEnv[name] = Deno.env.get(name)
    Deno.env.set(name, value)
  }
  try {
    let handler
    Deno.serve = (fn) => {
      handler = fn
    }
    const tokens = [
      {
        person: 'james',
        provider: 'google',
        destination: 'primary',
        sources: ['primary'],
        generation: 'a',
        token: await seal('test', 'james'),
      },
      {
        person: 'lee',
        provider: 'icloud',
        destination: 'https://caldav.icloud.com/home/',
        sources: ['https://caldav.icloud.com/home/'],
        generation: 'b',
        token: await seal(
          JSON.stringify({ email: 'demo@example.org', password: 'fixture' }),
          'lee',
        ),
      },
    ]
    const release = { enabled: true, release_at: '2099-12-25T00:00:00Z' }
    const events = [{
      id: 'event',
      title: 'Test',
      location: '',
      start_local: '2026-12-25T12:00:00',
      end_local: '2026-12-25T13:00:00',
      version: 1,
      repeat: { frequency: 'none' },
    }]
    const copies = [], writes = []
    const tables = {
      lj_calendar_release: [release],
      lj_cal_worker: [{ secret: 'worker' }],
      lj_calendar_events: events,
      lj_calendar_exceptions: [],
      lj_cal_copies: copies,
      lj_cal_tokens: tokens,
    }
    const imports=[]
    let eventReads = 0
    let failApple = true
    globalThis.fetch = async (input, opts = {}) => {
      const url = new URL(input.url || input)
      const method = opts.method || 'GET'
      if (url.hostname === 'test.invalid') {
        if (url.pathname === '/auth/v1/user') {
          return Response.json({ id: 'test', email: 'lee@lj.app' })
        }
        if(url.pathname.endsWith('/rpc/lj_import_google')){
          imports.push(JSON.parse(opts.body))
          return new Response(null,{status:204})
        }
        const table = tables[url.pathname.split('/').pop()]
        const matches = table.filter((row) =>
          ['entry', 'generation', 'person'].every((k) =>
            !url.searchParams.has(k) ||
            url.searchParams.get(k) === 'eq.' + row[k]
          )
        )
        const body = opts.body ? JSON.parse(opts.body) : null
        if (method === 'POST') {
          const record = { ...body, version: null, remote: body.person + '123' }
          table.push(record)
          return Response.json(record)
        }
        if (method === 'DELETE') {
          for (const row of matches) table.splice(table.indexOf(row), 1)
          return new Response(null, { status: 204 })
        }
        if (method === 'PATCH') {
          for (const row of matches) Object.assign(row, body)
        }
        const single = new Headers(opts.headers).get('accept')?.includes(
          'object+json',
        )
        return Response.json(single ? matches[0] : matches)
      }
      if (url.hostname === 'oauth2.googleapis.com') {
        return Response.json({ access_token: 'fixture' })
      }
      if (url.hostname === 'www.googleapis.com') {
        if (method === 'GET') {
          if(url.pathname.endsWith('calendarList'))return Response.json({items:[{id:'personal',primary:true,accessRole:'owner'},{id:'work',accessRole:'owner'}]})
          assert.match(url.pathname,/primary\/events/)
          eventReads++
          return Response.json({
            items: [{
              id:'party',iCalUID: 'party',
              summary: 'Party',
              start: { date: '2026-12-25' },
              end: { date: '2026-12-26' },
            }],
          })
        }
        writes.push('google ' + method)
        return method === 'DELETE'
          ? new Response(null, { status: 204 })
          : Response.json({ id: 'james123' })
      }
      if (url.hostname === 'caldav.icloud.com') {
        if (method === 'REPORT') {
          eventReads++
          return new Response(
            '<d:multistatus xmlns:d="DAV:"></d:multistatus>',
            { status: 207 },
          )
        }
        writes.push('apple ' + method)
        if (failApple) {
          failApple = false
          return new Response(null, { status: 503 })
        }
        return new Response(null, { status: 204 })
      }
      throw Error('unexpected host')
    }
    await import('../supabase/functions/calendar-google-callback/index.ts')
    const run = async (action = 'worker') =>
      handler(
        new Request('https://test.invalid', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer test',
            'x-calendar-worker': 'worker',
          },
          body: JSON.stringify({ action, month: '2026-12' }),
        }),
      )
    assert.equal((await run('status')).status, 403)
    assert.equal((await run('month')).status, 403)
    assert.equal((await run()).status, 200)
    assert.deepEqual(writes, ['google POST'])
    release.release_at = '2020-01-01T00:00:00Z'
    await run()
    assert.equal(tokens[1].issue, true)
    await run()
    assert.equal(tokens[1].issue, false)
    await run()
    assert.deepEqual(writes, ['google POST', 'apple PUT', 'apple PUT'])
    const data = await (await run('month')).json()
    assert.deepEqual(data.events, [])
    assert.equal((await (await run('status')).json()).connected, true)
    assert.equal(eventReads, 0)
    assert.equal(data.issue, false)
    events[0].version++
    await run()
    assert.deepEqual(writes.slice(-2).sort(), ['apple PUT', 'google PUT'])
    events.pop()
    await run()
    assert.deepEqual(writes.slice(-2).sort(), ['apple DELETE', 'google DELETE'])
    assert.equal(copies.length, 0)
    Object.assign(tokens[0],{destination:'personal',import_from:'2026-12-24',export_from:'2026-12-24'})
    await run()
    assert.equal(imports.length,1)
    assert.equal(imports[0].who,'james')
    assert.equal(imports[0].items[0].remote,'party')
    assert.equal(copies.length,0)
  } finally {
    Deno.serve = oldServe
    globalThis.fetch = oldFetch
    for (const [name, value] of Object.entries(oldEnv)) {
      if (value === undefined) Deno.env.delete(name)
      else Deno.env.set(name, value)
    }
  }
})
