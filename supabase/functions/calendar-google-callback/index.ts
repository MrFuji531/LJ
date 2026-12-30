import { personal } from './personal.mjs'
import { createClient } from 'npm:@supabase/supabase-js@2.112.2'
import { DateTime } from 'npm:luxon@3.7.2'
import { desired, zone } from './events.mjs'
const env = (s: string) => Deno.env.get(s)!
const base = env('SUPABASE_URL'), callback = 'https://mrfuji531.github.io/LJ/'
import { apple, graphCopies, outlook, seal, unseal } from './providers.mjs'
const app = callback
const db = createClient(base, env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})
const credentials = {
  client_id: env('GOOGLE_CALENDAR_CLIENT_ID'),
  client_secret: env('GOOGLE_CALENDAR_CLIENT_SECRET'),
}
const headers = {
  'Access-Control-Allow-Origin': new URL(app).origin,
  'Access-Control-Allow-Headers':
    'authorization,apikey,content-type,x-client-info',
  'Cache-Control': 'no-store',
}
const send = (v: unknown, status = 200) => Response.json(v, { status, headers })
async function read(q: any) {
  const { data, error } = await q
  if (error) throw Error('database')
  return data
}
const accounts = () => db.from('lj_cal_tokens')
const copies = () => db.from('lj_cal_copies')
const ms = {
  client_id: env('OUTLOOK_CLIENT_ID'),
  client_secret: env('OUTLOOK_CLIENT_SECRET'),
}
const msBase = 'https://login.microsoftonline.com/common/oauth2/v2.0/'
async function token(args: Record<string, string>, provider = 'google') {
  const graph = provider === 'outlook'
  const r = await fetch(
    graph ? msBase + 'token' : 'https://oauth2.googleapis.com/token',
    {
      method: 'POST',
      body: new URLSearchParams({ ...(graph ? ms : credentials), ...args }),
    },
  )
  if (!r.ok) throw Error('auth')
  return r.json()
}
async function google(
  access: string,
  path: string,
  method = 'GET',
  body?: any,
) {
  const r = await fetch('https://www.googleapis.com/calendar/v3/' + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + access,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (method === 'DELETE' && [204, 404, 410].includes(r.status)) return
  if (!r.ok) throw Error(String(r.status))
  return r.json()
}
async function list(access: string, path: string) {
  const rows = []
  let cursor = ''
  do {
    const data = await google(
      access,
      path + (cursor ? '&pageToken=' + encodeURIComponent(cursor) : ''),
    )
    rows.push(...(data.items || []))
    cursor = data.nextPageToken
  } while (cursor)
  return rows
}
async function connect(a: any, pending = false) {
  const field = pending ? 'pending' : 'token'
  const provider = pending ? a.next_provider || 'google' : a.provider
  const secret = await unseal(a[field], a.person, provider)
  if (provider === 'icloud') return apple(secret)
  const data = await token({
    grant_type: 'refresh_token',
    refresh_token: secret,
  }, provider)
  if (data.refresh_token || !a[field].startsWith('v1.')) {
    const updated = await seal(data.refresh_token || secret, a.person)
    await read(
      accounts().update({ [field]: updated }).eq('person', a.person).eq(
        'generation',
        a.generation,
      ).eq(field, a[field]),
    )
    a[field] = updated
  }
  if (provider === 'outlook') return outlook(data.access_token)
  const bearer = data.access_token
  return {
    async primary() {
      const c = (await list(
        bearer,
        'users/me/calendarList?minAccessRole=owner&fields=nextPageToken,items(id,primary,accessRole)',
      )).find((x) => x.primary)
      if (!c?.primary || c.accessRole !== 'owner') throw Error('No primary')
      return c.id
    },
    async upcoming(from: string) {
      const q = new URLSearchParams({
        timeMin: DateTime.fromISO(from, { zone }).toISO()!,
        maxResults: '2500',
        singleEvents: 'false',
        timeZone: zone,
        fields:
          'nextPageToken,items(id,summary,location,start,end,recurrence,recurringEventId,originalStartTime,status,extendedProperties,attendees(self,responseStatus))',
      })
      return personal(await list(bearer, path('primary') + '?' + q), from)
    },
    async calendars() {
      return (await list(bearer, 'users/me/calendarList?minAccessRole=writer'))
        .map((c) => ({
          id: c.id,
          name: c.summaryOverride || c.summary,
          write: ['writer', 'owner'].includes(c.accessRole),
        }))
    },
    async write(id: string, item: any, body: any) {
      const endpoint = path(id),
        url = endpoint + '/' + item.remote + '?sendUpdates=none'
      if (!body) return google(bearer, url, 'DELETE')
      if (item.version === null) {
        try {
          return await google(bearer, endpoint + '?sendUpdates=none', 'POST', {
            ...body,
            id: item.remote,
          })
        } catch (e) {
          if (!(e instanceof Error) || e.message !== '409') throw e
        }
      }
      return google(bearer, url, 'PUT', body)
    },
  }
}
const path = (id: string) => 'calendars/' + encodeURIComponent(id) + '/events'
async function all(table: string, by: string, person?: string) {
  const rows = []
  for (let i = 0;; i += 500) {
    let q = db.from(table).select('*').order(by)
    if (person) q = q.eq('person', person)
    if (table === 'lj_calendar_exceptions') q = q.order('original_start')
    const batch = await read(q.range(i, i + 499))
    rows.push(...batch)
    if (batch.length < 500) return rows
  }
}
async function push(person: string) {
  const now = new Date().toISOString()
  const row = await read(
    accounts().update({ lease: new Date(Date.now() + 120000).toISOString() })
      .eq('person', person).not('token', 'is', null).or(
        'lease.is.null,lease.lt.' + now,
      ).select().maybeSingle(),
  )
  if (!row) return
  try {
    const events = (await all('lj_calendar_events', 'id')).filter((e) =>
      !row.export_from ||
      Date.parse(e.created_at) >= Date.parse(row.export_from)
    )
    const changes = await all('lj_calendar_exceptions', 'event_id')
    const wanted = row.provider === 'outlook'
      ? graphCopies(events, changes)
      : desired(events, changes, (d: string) =>
        DateTime.fromISO(d, { zone }).endOf('day').toUTC().toFormat(
          "yyyyMMdd'T'HHmmss'Z'",
        ))
    const entries = await all('lj_cal_copies', 'entry', person)
    const existing = new Map(entries.map((e) => [e.entry, e]))
    let adapter: any
    const writer = async () => adapter ||= await connect(row)
    if (row.import_from && row.provider === 'google') {
      const api = await writer()
      if (await api.primary() !== row.destination) {
        throw Error('Account changed')
      }
      await read(
        db.rpc('lj_import_google', {
          who: person,
          gen: row.generation,
          items: await api.upcoming(row.import_from),
          first_day: row.import_from,
        }),
      )
    }
    let budget = 25
    for (const item of entries) {
      if (!wanted.has(item.entry)) {
        if (--budget < 0) break
        await (await writer()).write(row.destination, item, null)
        await read(
          copies().delete().eq('person', person).eq('entry', item.entry),
        )
      }
    }
    for (const [entry, { body, version }] of wanted) {
      let item = existing.get(entry)
      if (item?.version === version) continue
      if (--budget < 0) break
      if (!item) {
        item = await read(copies().insert({ person, entry }).select().single())
      }
      let external_id = null
      try {
        const result = await (await writer()).write(
          row.destination,
          item,
          body,
          version,
        )
        if (row.provider === 'outlook') external_id = result
      } catch (e) {
        if (
          item.version === null || !(e instanceof Error) ||
          !['404', '410'].includes(e.message)
        ) throw e
        await read(copies().delete().eq('person', person).eq('entry', entry))
        continue
      }
      await read(
        copies().update({ version, external_id }).eq('person', person).eq(
          'entry',
          entry,
        ),
      )
    }
    await read(
      accounts().update({
        lease: null,
        issue: false,
        ...(budget >= 0 ? { synced: now } : {}),
      }).eq('person', person).eq('generation', row.generation),
    )
  } catch {
    await read(
      accounts().update({ lease: null, issue: true }).eq('person', person).eq(
        'generation',
        row.generation,
      ),
    )
  }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  try {
    const release = await read(
      db.from('lj_calendar_release').select('*').single(),
    )
    const live = release.enabled && Date.parse(release.release_at) <= Date.now()
    const input = await req.json()
    const { action } = input
    if (action === 'worker') {
      const key = req.headers.get('x-calendar-worker')
      if (
        !key ||
        key !==
          (await read(db.from('lj_cal_worker').select('secret').single()))
            .secret
      ) return send({}, 403)
      await Promise.all((live ? ['james', 'lee'] : ['james']).map(push))
      return send({ ok: true })
    }
    if (action === 'finish') {
      if (!input.state || !input.code) return send({}, 400)
      const session = await read(
        accounts().update({ state: null }).eq(
          'state',
          input.state,
        ).gt('expires', new Date().toISOString()).select(
          'person,next_provider,generation',
        ).single(),
      )
      const person = session.person
      const data = await token({
        grant_type: 'authorization_code',
        code: input.code,
        redirect_uri: callback,
      }, session.next_provider || 'google')
      if (!data.refresh_token) throw Error('auth')
      await read(
        accounts().update({ pending: await seal(data.refresh_token, person) })
          .eq('person', person).eq('generation', session.generation).is(
            'state',
            null,
          ),
      )
      return send({ ok: true })
    }
    const { data: { user } } = await db.auth.getUser(
      (req.headers.get('Authorization') || '').replace(/^Bearer /, ''),
    )
    const person = user?.email === 'james@lj.app'
      ? 'james'
      : live && user?.email === 'lee@lj.app'
      ? 'lee'
      : null
    if (!person) return send({}, 403)
    const row = await read(
      accounts().select('*').eq('person', person).maybeSingle(),
    )
    if (action === 'icloud') {
      if (
        row?.token || typeof input.email !== 'string' ||
        !/^\S+@\S+$/.test(input.email) || typeof input.password !== 'string' ||
        !/^([a-z]{4}-){3}[a-z]{4}$/i.test(input.password)
      ) return send({}, 400)
      const secret = JSON.stringify({
        email: input.email,
        password: input.password,
      })
      const calendars = await apple(secret).calendars()
      if (!calendars.length) return send({}, 422)
      await read(
        accounts().upsert({
          person,
          state: null,
          pending: await seal(secret, person),
          next_provider: 'icloud',
        }),
      )
      return send({ ok: true })
    }
    if (action === 'start') {
      const next_provider = input.provider === 'outlook' ? 'outlook' : 'google'
      if (row?.token && row.provider !== next_provider) return send({}, 409)
      if (next_provider === 'outlook' && !(ms.client_id && ms.client_secret)) {
        return send({}, 503)
      }
      const state = crypto.randomUUID()
      await read(
        accounts().upsert({
          person,
          state,
          next_provider,
          pending: null,
          expires: new Date(Date.now() + 600000).toISOString(),
        }),
      )
      if (next_provider === 'outlook') {
        const q = new URLSearchParams({
          client_id: ms.client_id,
          redirect_uri: callback,
          response_type: 'code',
          state,
          prompt: 'select_account',
          scope:
            'offline_access https://graph.microsoft.com/Calendars.ReadWrite',
        })
        return send({ url: msBase + 'authorize?' + q })
      }
      const query = new URLSearchParams({
        client_id: credentials.client_id,
        redirect_uri: callback,
        response_type: 'code',
        state,
        access_type: 'offline',
        prompt: 'consent select_account',
        scope:
          'https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events',
      })
      return send({
        url: 'https://accounts.google.com/o/oauth2/v2/auth?' + query,
      })
    }
    if (action === 'cancel') {
      if (row) {
        await read(
          accounts().update({ state: null, pending: null, next_provider: null })
            .eq('person', person),
        )
      }
      return send({ ok: true })
    }
    if (action === 'account' || action === 'review' || action === 'confirm') {
      if (
        !row?.pending || row.next_provider !== 'google' ||
        Date.parse(row.expires) < Date.now()
      ) return send({}, 400)
      const adapter: any = await connect(row, true)
      const destination = await adapter.primary()
      if (row.token && row.destination !== destination) {
        return send({ wrong: true })
      }
      if (action === 'account') return send({ destination })
      if (input.destination !== destination) return send({}, 409)
      const from = row.import_from ||
        DateTime.now().setZone(zone).plus({ days: 1 }).toISODate()
      if (action === 'review') {
        const items = await adapter.upcoming(from)
        const series = items.filter((e: any) => e.repeat.rules).length
        return send({
          destination,
          from,
          series,
          events: items.length - series,
        })
      }
      if (input.destination !== destination || input.from !== from) {
        return send({}, 409)
      }
      await read(
        accounts().update({
          provider: 'google',
          token: row.pending,
          pending: null,
          next_provider: null,
          state: null,
          destination,
          export_from: row.export_from || new Date().toISOString(),
          import_from: from,
          synced: null,
          issue: false,
        }).eq('person', person).eq('pending', row.pending).select('person')
          .single(),
      )
      await push(person)
      return send({ ok: true })
    }
    if (action === 'disconnect') {
      await read(
        accounts().delete().eq('person', person).or(
          'lease.is.null,lease.lt.' + new Date().toISOString(),
        ).select().single(),
      )
      if (input.clear) {
        await read(
          db.from('lj_google_events').delete().eq('created_by', person),
        )
      }
      return send({ ok: true })
    }
    // Older clients still ask for a month. Never fetch provider events.
    if (action === 'status' || action === 'month') {
      return send({
        outlook: !!(ms.client_id && ms.client_secret),
        provider: row?.pending ? row.next_provider : row?.provider,
        connected: !!row?.token,
        pending: !!row?.pending && Date.parse(row.expires) > Date.now() &&
          row.next_provider === 'google',
        destination: row?.destination,
        synced: row?.synced,
        issue: !!row?.issue,
        events: [],
      })
    }
    if (!row || !(row.pending || row.token)) return send({}, 400)
    const provider = await connect(row, !!row.pending)
    const calendars: { id: string; name: string; write: boolean }[] =
      await provider.calendars()
    if (action === 'options') {
      return send({
        calendars: calendars.filter((c) => c.write),
        sources: [],
        destination: row.destination,
      })
    }
    if (action === 'save' && (row.next_provider || row.provider) !== 'google') {
      const { destination } = input
      if (!calendars.some((c) => c.write && c.id === destination)) {
        return send({}, 400)
      }
      if (row.token && row.destination !== destination) return send({}, 409)
      await read(
        accounts().update({
          provider: row.pending ? row.next_provider || 'google' : row.provider,
          next_provider: null,
          token: row.pending || row.token,
          pending: null,
          sources: [],
          destination,
          issue: false,
          state: null,
        }).eq('person', person).eq('generation', row.generation).select()
          .single(),
      )
      return send({ ok: true })
    }
    return send({}, 400)
  } catch {
    return send({ error: 'Calendar unavailable' }, 503)
  }
})
