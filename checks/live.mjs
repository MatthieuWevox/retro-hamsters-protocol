import test from 'node:test'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { Redis } from 'ioredis'
import http from '../schemas/openapi.v1.json' with { type: 'json' }
import { validate } from '../tools/validation.mjs'

// Contrôle optionnel sur un service local de recette. Ne conserver ni trames ni secrets.
const endpoint = new URL(process.env.API_URL ?? 'http://127.0.0.1:3100')
const root = http.servers[0].url
const operations = new Map()
for (const [path, methods] of Object.entries(http.paths)) {
  for (const [method, definition] of Object.entries(methods)) {
    operations.set(definition.operationId, { ...definition, path, method: method.toUpperCase() })
  }
}
const model = (doc) => doc.content['application/json'].schema.$ref.split('/').at(-1)

test('Échanges HTTP et Redis conformes aux modèles V1', { timeout: 30000 }, async (t) => {
  const visited = new Set()
  let adapter, game
  const sessions = new Set()
  async function send(operationId, session, body = {}, expected = 200) {
    const op = operations.get(operationId)
    const headers = {}
    if (op.security[0]?.adapter) headers['X-Adapter-Token'] = adapter.adapterToken
    if (op.security[0]?.session) headers.Authorization = 'Bearer ' + session.token
    if (op.requestBody) {
      validate(model(op.requestBody), body)
      headers['Content-Type'] = 'application/json'
    }
    const url = new URL(root + op.path.replace('{id}', game), endpoint)
    const response = await fetch(url, {
      headers,
      method: op.method,
      body: op.requestBody ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
    })
    assert.equal(response.status, expected, operationId + ' · statut HTTP')
    assert.equal(
      Number(response.headers.get('x-ratelimit-limit')),
      op['x-requests-per-minute'],
      operationId + ' · plafond annoncé',
    )
    const name = model(op.responses[expected] ?? op.responses.default)
    const data = validate(name, await response.json())
    if (name === 'Admission') sessions.add(data)
    if (expected === 200 && (operationId === 'leave' || operationId === 'resume'))
      sessions.delete(session)
    visited.add(operationId)
    return data
  }
  adapter = await send('register', null, {}, 201)
  const host = await send('create', null, { name: 'Pia' }, 201)
  game = host.gameId
  t.after(async () => {
    for (const s of sessions) await send('leave', s).catch(() => {})
  })
  const { password } = await send('code', host)
  assert(password === host.password)
  const prefix = 'rh:game:' + host.instanceId + ':'
  const redis = new Redis({
    host: process.env.REDIS_HOST ?? endpoint.hostname,
    port: Number(process.env.REDIS_PORT ?? 6379),
    username: adapter.username,
    password: adapter.redisPassword,
    enableReadyCheck: false,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: () => null,
    commandTimeout: 3000,
  })
  redis.on('error', () => {})
  t.after(() => redis.disconnect())
  await redis.connect()
  const streams = { events: 'GameEvent', fx: 'FxEvent', social: 'SocialEvent' }
  const messages = []
  redis.on('message', (topic, payload) => messages.push([topic, payload]))
  await redis.subscribe(...Object.keys(streams).map((s) => prefix + s))
  await send('settings', host, { map: 'small', hamsters: 1, spectators: 'private' })
  const viewer = await send('spectate', null, { password })
  const access = await send('access', viewer)
  assert.equal(access.role, 'spectator')
  const refusal = await send('me', viewer, { ready: true }, 403)
  assert.equal(refusal.error.code, 'FORBIDDEN')
  const guest = await send('join', null, { password, name: 'Ada' })
  await send('me', host, { ready: true })
  const request = { resumeId: randomBytes(32).toString('base64url') }
  const player = await send('resume', guest, request)
  const retry = await send('resume', guest, request)
  assert(retry.token === player.token && retry.revision === player.revision)
  sessions.delete(retry)
  await send('heartbeat', player)
  await send('resume', guest, request, 401)
  await send('me', player, { ready: true })
  await send('start', host)
  const before = await send('state', viewer)
  await send('social', player, { kind: 'emote', emote: 'hello' })
  const action = {
    kind: 'rocket',
    turnId: before.turn.id,
    commandId: 'essai-1',
    power: 60,
    angle: -35,
    direction: 'right',
  }
  const ack = await send('actions', host, action)
  assert.deepEqual(await send('actions', host, action), ack)
  let current
  for (let i = 0; i < 60; i++) {
    await delay(50)
    current = await send('state', player)
    if (current.phase === 'playing') break
  }
  assert.equal(current.turn.id, before.turn.id + 1)
  assert.notDeepEqual(before.terrain, current.terrain)
  assert.equal(current.players[0].inventory.rocket, before.players[0].inventory.rocket - 1)
  await send('leave', player)
  const paused = await send('state', viewer)
  assert.equal(paused.phase, 'paused')
  const input = { name: 'Sam', password }
  const offer = await send('join', null, input, 202)
  const replacement = await send('join', null, {
    ...input,
    confirmSeat: offer.seat,
    instanceId: offer.instanceId,
  })
  assert.equal(replacement.name, offer.name)
  const end = await send('heartbeat', replacement)
  for (let i = 0; i < 40 && messages.length < end.revision - host.revision + 2; i++) await delay(50)
  let latest = host.revision
  const seen = new Set()
  for (const [topic, payload] of messages) {
    assert(topic.startsWith(prefix))
    const stream = topic.slice(prefix.length)
    const event = validate(streams[stream], JSON.parse(payload))
    assert.equal(event.instanceId, host.instanceId)
    if (stream === 'events') assert.equal(event.revision, ++latest)
    if (event.type === 'actionResolved') assert.deepEqual(event.data.state.terrain, current.terrain)
    seen.add(stream)
  }
  assert.equal(latest, end.revision)
  assert.deepEqual(seen, new Set(Object.keys(streams)))
  assert.deepEqual(visited, new Set(operations.keys()))
  t.diagnostic(visited.size + ' routes, ' + messages.length + ' messages sur ' + seen.size + ' canaux.')
})
