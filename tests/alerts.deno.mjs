import assert from 'node:assert/strict'
import webpush from 'npm:web-push@3.6.7'
import { createECDH, randomBytes } from 'node:crypto'
Deno.test('only the partner receives the encrypted notification', async () => {
  const original = fetch, serve = Deno.serve
  const keys = webpush.generateVAPIDKeys()
  Deno.env.set('SUPABASE_URL', 'https://db.invalid')
  Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'test')
  Deno.env.set('LJ_VAPID_PUBLIC', keys.publicKey)
  Deno.env.set('LJ_VAPID_PRIVATE', keys.privateKey)
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/fixture',
    keys: {
      p256dh: createECDH('prime256v1').generateKeys('base64url'),
      auth: randomBytes(16).toString('base64url'),
    },
  }
  let run, posts = 0
  Deno.serve = (h) => {
    run = h
  }
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url)
    if (u.pathname.endsWith('/lj_cal_worker')) {
      return Response.json({ secret: 'fixture' })
    }
    if (u.pathname.endsWith('/lj_devices')) {
      assert.equal(u.searchParams.get('person'), 'eq.lee')
      assert.match(u.searchParams.get('tabs'), /calendar/)
      return Response.json([{ subscription }])
    }
    assert.equal(url, subscription.endpoint)
    assert.ok(!new TextDecoder().decode(opts.body).includes('Dinner'))
    posts++
    return new Response(null, { status: 201 })
  }
  try {
    await import('../supabase/functions/lj-alert/index.ts')
    const result = await run(
      new Request('https://db.invalid', {
        method: 'POST',
        headers: { 'x-calendar-worker': 'fixture' },
        body: JSON.stringify({
          tab: 'calendar',
          title: 'Dinner',
          recipient: 'lee',
          id: 'test',
        }),
      }),
    )
    assert.equal(result.status, 200)
    assert.equal(posts, 1)
  } finally {
    globalThis.fetch = original
    Deno.serve = serve
  }
})
