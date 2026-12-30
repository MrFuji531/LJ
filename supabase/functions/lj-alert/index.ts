import { createClient } from 'npm:@supabase/supabase-js@2.112.2'
import webpush from 'npm:web-push@3.6.7'
const env = (key: string) => Deno.env.get(key)!
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { persistSession: false },
})
const devices = () => db.from('lj_devices')
const labels: Record<string, string> = {
  calendar: 'Our Calendar',
  shows: 'TV Shows',
  movies: 'Movies',
  todo: 'To-Do',
}
const headers = {
  'Access-Control-Allow-Origin': 'https://mrfuji531.github.io',
  'Access-Control-Allow-Headers':
    'authorization,apikey,content-type,x-client-info',
  'Cache-Control': 'no-store',
}
const send = (data: unknown, status = 200) =>
  Response.json(data, { headers, status })
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  try {
    const data = await req.json()
    const secret = req.headers.get('x-calendar-worker')
    if (secret) {
      if (
        secret !==
          (await db.from('lj_cal_worker').select('secret').single()).data
            ?.secret
      ) return send({}, 403)
      const { recipient, tab, title, day, id } = data
      const list = await devices().select('*').eq('person', recipient).contains(
        'tabs',
        [tab],
      )
      if (list.error) throw list.error
      const actor = recipient === 'lee' ? 'James' : 'Lee'
      await Promise.all(list.data.map(async (device) => {
        const payload = JSON.stringify({
          heading: labels[tab],
          body: actor + ' added ' + title +
            (day
              ? ' · ' +
                new Date(day + 'T00:00Z').toLocaleDateString('en-AU', {
                  day: 'numeric',
                  month: 'short',
                  timeZone: 'UTC',
                })
              : ''),
          tab,
          day,
          id,
          recipient,
        })
        const request = webpush.generateRequestDetails(
          device.subscription,
          payload,
          {
            TTL: 86400,
            urgency: 'high',
            vapidDetails: {
              subject: 'https://mrfuji531.github.io/LJ/',
              publicKey: env('LJ_VAPID_PUBLIC'),
              privateKey: env('LJ_VAPID_PRIVATE'),
            },
          },
        )
        const result = await fetch(request.endpoint, {
          method: 'POST',
          headers: request.headers,
          body: request.body,
          redirect: 'error',
        })
        await result.body?.cancel()
        if ([404, 410].includes(result.status)) {
          await devices().delete().eq('endpoint', device.endpoint)
        } else if (!result.ok) throw Error('Delivery failed')
      }))
      return send({ ok: true })
    }
    const { data: { user } } = await db.auth.getUser(
      (req.headers.get('authorization') || '').replace(/^Bearer /, ''),
    )
    const person = user?.email === 'james@lj.app'
      ? 'james'
      : user?.email === 'lee@lj.app'
      ? 'lee'
      : null
    if (!person) return send({}, 403)
    const { action, subscription, tabs } = data
    const endpoint = subscription?.endpoint
    if (action === 'status') {
      const result = endpoint
        ? await devices().select('tabs').eq('person', person).eq(
          'endpoint',
          endpoint,
        ).maybeSingle()
        : null
      if (result?.error) throw result.error
      return send({ key: env('LJ_VAPID_PUBLIC'), tabs: result?.data?.tabs })
    }
    if (
      !endpoint ||
      !/^https:\/\/(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com)\//
        .test(endpoint)
    ) return send({}, 400)
    if (action === 'off') {
      const { error } = await devices().delete().eq('endpoint', endpoint).eq(
        'person',
        person,
      )
      if (error) throw error
    } else {
      if (
        action !== 'save' || !Array.isArray(tabs) || !tabs.every((t) =>
          Object.hasOwn(labels, t)
        ) || !subscription.keys?.auth || !subscription.keys.p256dh
      ) return send({}, 400)
      const { error } = await devices().upsert({
        person,
        endpoint,
        subscription,
        tabs,
      })
      if (error) throw error
    }
    return send({ ok: true })
  } catch {
    return send({}, 503)
  }
})
