import { DateTime } from 'npm:luxon@3.7.2'
import { XMLParser } from 'npm:fast-xml-parser@5.12.1'
import ICAL from 'npm:ical.js@2.2.1'
import rules from 'npm:rrule@2.8.1'
import { payload, zone } from './events.mjs'

const bytes = (s) => new TextEncoder().encode(s)
const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const base64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)))
const key = () =>
  crypto.subtle.importKey(
    'raw',
    from64(Deno.env.get('LJ_CALENDAR_KEY')),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
export async function seal(value, owner) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: bytes(owner) },
    await key(),
    bytes(value),
  )
  return 'v1.' + base64(iv) + '.' + base64(encrypted)
}
export async function unseal(value, owner, provider) {
  if (!value.startsWith('v1.') && provider === 'google') return value
  const [, iv, data] = value.split('.')
  return new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: from64(iv), additionalData: bytes(owner) },
      await key(),
      from64(data),
    ),
  )
}

const fmt = "yyyy-MM-dd'T'HH:mm:ss"
const compact = (s) => s.replace(/[-:]/g, '')
const many = (x) => x == null ? [] : Array.isArray(x) ? x : [x]
const esc = (s) =>
  String(s || '').replace(/\\/g, '\\\\').replace(/\r\n?|\n/g, '\\n').replace(
    /[,;]/g,
    '\\$&',
  )
const fold = (line) => {
  let out = '', length = 0
  for (const c of line) {
    const n = bytes(c).length
    if (length + n > 75) {
      out += '\r\n '
      length = 1
    }
    out += c
    length += n
  }
  return out
}
export function ics(body, id, version) {
  const time = (k, v) =>
    k +
    (v.date
      ? ';VALUE=DATE:' + compact(v.date)
      : ';TZID=' + zone + ':' + compact(v.dateTime))
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LJ//Calendar//EN',
    'BEGIN:VTIMEZONE',
    'TZID:Australia/Melbourne',
    'BEGIN:DAYLIGHT',
    'DTSTART:20081005T020000',
    'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=1SU',
    'TZOFFSETFROM:+1000',
    'TZOFFSETTO:+1100',
    'END:DAYLIGHT',
    'BEGIN:STANDARD',
    'DTSTART:20080406T030000',
    'RRULE:FREQ=YEARLY;BYMONTH=4;BYDAY=1SU',
    'TZOFFSETFROM:+1100',
    'TZOFFSETTO:+1000',
    'END:STANDARD',
    'END:VTIMEZONE',
    'BEGIN:VEVENT',
    'UID:' + id + '@lj-calendar',
    'DTSTAMP:' + DateTime.utc().toFormat("yyyyMMdd'T'HHmmss'Z'"),
    'SEQUENCE:' + version,
    time('DTSTART', body.start),
    time('DTEND', body.end),
    'SUMMARY:' + esc(body.summary),
    'LOCATION:' + esc(body.location),
    ...(body.recurrence || []),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].map(fold).join('\r\n')
}
export function parseICS(text) {
  const root = new ICAL.Component(ICAL.parse(text))
  return root.getAllSubcomponents('vevent').flatMap((c) => {
    const uid = c.getFirstPropertyValue('uid')
    if (
      !uid || uid.endsWith('@lj-calendar') ||
      c.getFirstPropertyValue('status') === 'CANCELLED'
    ) return []
    const ev = new ICAL.Event(c)
    const time = (v, name) => {
      if (v.isDate) return { date: v.toString() }
      const tz = c.getFirstProperty(name)?.getParameter('tzid')
      const local = DateTime.fromISO(v.toString(), { zone: tz || zone })
      return {
        dateTime: local.isValid ? local.toISO() : v.toJSDate().toISOString(),
      }
    }
    return [{
      iCalUID: uid,
      summary: ev.summary,
      location: ev.location,
      start: time(ev.startDate, 'dtstart'),
      end: time(ev.endDate, 'dtend'),
    }]
  })
}

export function appleURL(path, base = 'https://caldav.icloud.com/') {
  const u = new URL(path, base)
  if (
    u.protocol !== 'https:' || u.username || u.password || u.port ||
    !/^([a-z0-9]+-)?caldav\.icloud\.com$/.test(u.hostname)
  ) throw Error('invalid DAV server')
  return u.href
}
const xml = new XMLParser({
  removeNSPrefix: true,
  parseTagValue: false,
  ignoreAttributes: false,
})
const envelope = (name, content) =>
  '<?xml version="1.0" encoding="utf-8"?><' + name +
  ' xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' + content + '</' +
  name + '>'
export function apple(credentials) {
  const { email, password } = JSON.parse(credentials)
  const authorization = 'Basic ' + base64(bytes(email + ':' + password))
  async function request(url, method, body, extra = {}) {
    let target = appleURL(url)
    for (let i = 0; i < 4; i++) {
      const res = await fetch(target, {
        method,
        redirect: 'manual',
        headers: { Authorization: authorization, ...extra },
        body,
      })
      if ([301, 302, 307, 308].includes(res.status)) {
        target = appleURL(res.headers.get('location'), target)
        continue
      }
      if (
        !res.ok && !(method === 'DELETE' && [404, 410].includes(res.status))
      ) throw Error(String(res.status))
      return { target, text: await res.text() }
    }
    throw Error('redirect')
  }
  async function dav(url, props, depth = '0', report = false) {
    const { text, target } = await request(
      url,
      report ? 'REPORT' : 'PROPFIND',
      report ? props : envelope('d:propfind', '<d:prop>' + props + '</d:prop>'),
      { 'Content-Type': 'application/xml; charset=utf-8', Depth: depth },
    )
    if (/<!DOCTYPE/i.test(text)) throw Error('invalid response')
    const data = xml.parse(text).multistatus
    // An empty CalDAV collection returns a successful, empty multistatus.
    if (data === '' && report) return []
    if (!data || typeof data !== 'object') throw Error('invalid response')
    return many(data.response).map((r) => ({
      href: appleURL(r.href, target),
      ...Object.assign(
        {},
        ...many(r.propstat).filter((p) => p.status?.includes(' 200 ')).map(
          (p) => p.prop,
        ),
      ),
    }))
  }
  return {
    async calendars() {
      const [user] = await dav('/', '<d:current-user-principal/>')
      const [principal] = await dav(
        appleURL(user['current-user-principal'].href, user.href),
        '<c:calendar-home-set/>',
      )
      const rows = await dav(
        appleURL(principal['calendar-home-set'].href, principal.href),
        '<d:displayname/><d:resourcetype/><d:current-user-privilege-set/><c:supported-calendar-component-set/>',
        '1',
      )
      return rows.filter((r) =>
        r.resourcetype?.calendar !== undefined &&
        (!r['supported-calendar-component-set'] ||
          many(r['supported-calendar-component-set'].comp).some((c) =>
            c['@_name'] === 'VEVENT'
          ))
      ).map((r) => ({
        id: r.href,
        name: r.displayname || 'iCloud',
        write: many(r['current-user-privilege-set']?.privilege).some((p) =>
          ['all', 'write', 'bind'].some((k) => k in p)
        ),
      }))
    },
    async events(id, from) {
      const range = ' start="' + from.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'") +
        '" end="' +
        from.plus({ months: 1 }).toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'") + '"'
      const report = envelope(
        'c:calendar-query',
        '<d:prop><c:calendar-data><c:expand' + range +
          '/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range' +
          range + '/></c:comp-filter></c:comp-filter></c:filter>',
      )
      return (await dav(id, report, '1', true)).flatMap((r) =>
        r['calendar-data'] ? parseICS(r['calendar-data']) : []
      )
    },
    async write(id, item, body, version) {
      const url = appleURL(id).replace(/\/?$/, '/') + item.remote + '.ics'
      if (!body) return request(url, 'DELETE')
      await request(url, 'PUT', ics(body, item.remote, version), {
        'Content-Type': 'text/calendar; charset=utf-8',
      })
    },
  }
}

const graph = 'https://graph.microsoft.com/v1.0/me/'
const graphTime = (t) => ({
  dateTime: t.date ? t.date + 'T00:00:00' : t.dateTime,
  timeZone: 'AUS Eastern Standard Time',
})
export function outlook(bearer) {
  async function request(url, method = 'GET', body) {
    if (
      new URL(url).origin !== 'https://graph.microsoft.com' ||
      !new URL(url).pathname.startsWith('/v1.0/')
    ) throw Error('invalid Graph server')
    const r = await fetch(url, {
      method,
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + bearer,
        'Content-Type': 'application/json',
        Prefer:
          'IdType="ImmutableId", outlook.timezone="AUS Eastern Standard Time"',
      },
      body: body && JSON.stringify(body),
    })
    if (method === 'DELETE' && [204, 404, 410].includes(r.status)) return
    if (!r.ok) throw Error(String(r.status))
    return r.json()
  }
  async function pages(path) {
    let url = graph + path
    const rows = []
    while (url) {
      const data = await request(url)
      rows.push(...data.value)
      url = data['@odata.nextLink']
    }
    return rows
  }
  const path = (id) => 'calendars/' + encodeURIComponent(id) + '/'
  return {
    async calendars() {
      return (await pages('calendars?$select=id,name,canEdit')).map((c) => ({
        id: c.id,
        name: c.name,
        write: c.canEdit,
      }))
    },
    async events(id, from) {
      const q = new URLSearchParams({
        startDateTime: from.toISO(),
        endDateTime: from.plus({ months: 1 }).toISO(),
        $top: '500',
        $select:
          'id,iCalUId,subject,start,end,isAllDay,location,isCancelled,transactionId',
      })
      return (await pages(path(id) + 'calendarView?' + q)).filter((e) =>
        !e.isCancelled && !e.transactionId?.startsWith('lj-')
      ).map((e) => {
        const time = (t) =>
          e.isAllDay
            ? { date: t.dateTime.slice(0, 10) }
            : { dateTime: t.dateTime + (t.timeZone === 'UTC' ? 'Z' : '') }
        return {
          id: e.id,
          iCalUID: e.iCalUId,
          summary: e.subject,
          start: time(e.start),
          end: time(e.end),
          location: e.location?.displayName,
        }
      })
    },
    async write(id, item, body) {
      const endpoint = graph + path(id) + 'events'
      const url = endpoint + '/' + encodeURIComponent(item.external_id)
      if (!body) {
        if (item.external_id) await request(url, 'DELETE')
        return
      }
      const data = {
        subject: body.summary,
        start: graphTime(body.start),
        end: graphTime(body.end),
        isAllDay: !!body.start.date,
        location: { displayName: body.location },
      }
      if (item.external_id) {
        await request(url, 'PATCH', data)
        return item.external_id
      }
      return (await request(endpoint, 'POST', {
        ...data,
        transactionId: 'lj-' + item.remote,
      })).id
    },
  }
}

// Graph cannot represent arbitrary EXDATEs. Send individual occurrences through
// a rolling horizon so the same versions and cancellations apply on both phones.
export function graphCopies(events, edits, now = DateTime.now()) {
  const wanted = new Map()
  for (const e of events) {
    const f = e.repeat.frequency
    if (f === 'none') {
      wanted.set(e.id, { body: payload(e), version: e.version })
      continue
    }
    const start = DateTime.fromISO(e.start_local, { zone: 'utc' })
    const duration = DateTime.fromISO(e.end_local, { zone: 'utc' }).toMillis() -
      start.toMillis()
    const { RRule } = rules
    const rule = new RRule({
      dtstart: start.toJSDate(),
      freq: ({
        weekly: RRule.WEEKLY,
        fortnightly: RRule.WEEKLY,
        monthly: RRule.MONTHLY,
        yearly: RRule.YEARLY,
      })[f] ?? RRule.DAILY,
      interval: f === 'fortnightly' ? 2 : 1,
      byweekday: f === 'weekdays' ? [0, 1, 2, 3, 4] : undefined,
      count: e.repeat.count || undefined,
      until: e.repeat.until
        ? DateTime.fromISO(e.repeat.until, { zone: 'utc' }).endOf('day')
          .toJSDate()
        : undefined,
    })
    const end = DateTime.max(now.toUTC(), start).plus({ months: 13 })
    const changes = new Map(
      edits.filter((x) => x.event_id === e.id).map(
        (x) => [x.original_start, x],
      ),
    )
    for (const date of rule.between(start.toJSDate(), end.toJSDate(), true)) {
      const d = DateTime.fromJSDate(date, { zone: 'utc' }),
        key = d.toFormat(fmt)
      const x = changes.get(key)
      if (
        x?.cancelled || DateTime.fromISO(key, { zone }).toFormat(fmt) !== key
      ) continue
      const fields = x ||
        { ...e, start_local: key, end_local: d.plus(duration).toFormat(fmt) }
      wanted.set(e.id + '/' + key, {
        version: e.version,
        body: payload({ ...fields, repeat: null }),
      })
    }
  }
  return wanted
}
