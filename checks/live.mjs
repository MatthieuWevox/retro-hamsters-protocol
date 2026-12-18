import test from 'node:test'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { Redis } from 'ioredis'
import http from '../schemas/openapi.v2.json' with { type: 'json' }
import { decode, validate } from '../tools/validation.mjs'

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

test('Échanges HTTP et Redis conformes aux modèles V2', { timeout: 30000 }, async (t) => {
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
  const physics = await send('physics', null)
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
  const initial = await send('state', viewer)
  const stock = { rocket: null, grenade: null, pistol: 10 }
  assert.equal(initial.rules.defaultWeapon, 'rocket')
  assert.equal(initial.rules.burrowChance, Number(process.env.BURROW_CHANCE || 30))
  assert.equal(initial.rules.jumpDistance, 16)
  assert.equal(initial.rules.jumpHeight, 16)
  for (const team of initial.players) assert.deepEqual(team.inventory, stock)
  await send('social', player, { kind: 'emote', emote: 'hello' })

  const reports = new Map()
  async function play(session, input) {
    const before = await send('state', viewer)
    assert.equal(before.turn.seat, session.seat)
    const turnId = before.turn.id
    const action = { ...input, turnId, commandId: input.kind + '-' + turnId }
    const ack = await send('actions', session, action)
    assert.deepEqual(await send('actions', session, action), ack)
    let after = await send('state', viewer)
    if (input.kind === 'grenade') {
      assert.equal(after.phase, 'resolving')
      assert.equal(after.revision, ack.revision)
      assert.deepEqual(after.players, before.players)
      assert.deepEqual(after.terrain, before.terrain)
      assert.equal(after.resolutionUntil, ack.serverTime + physics.fuseMs + 580)
    }
    for (let i = 0; i < 160 && after.phase === 'resolving'; i++) {
      await delay(50)
      after = await send('state', viewer)
    }
    assert.equal(after.phase, 'playing')
    assert.equal(after.turn.id, turnId + (input.kind === 'jump' ? 0 : 1))
    if (input.kind === 'jump') assert.equal(after.turn.deadline, before.turn.deadline)
    if (input.kind === 'rocket' || input.kind === 'grenade')
      assert.notDeepEqual(after.terrain, before.terrain)
    else assert.deepEqual(after.terrain, before.terrain)
    const team = after.players.find((p) => p.seat === session.seat)
    assert.deepEqual(team.inventory, { ...stock, pistol: input.kind === 'pistol' ? 9 : 10 })
    const oldRows = decode(before.terrain)
    const changedRows = decode(after.terrain).flatMap((row, y) => (row === oldRows[y] ? [] : [y]))
    const result = { kind: input.kind, terrain: after.terrain, changedRows }
    if (input.kind === 'grenade') {
      assert.equal(after.revision, ack.revision + 2)
      reports.set(ack.revision, { kind: input.kind, terrain: before.terrain, changedRows: [] })
      reports.set(ack.revision + 1, { ...result, blast: true })
    } else reports.set(ack.revision, result)
    return team.hamsters[0]
  }

  const start = initial.players[0].hamsters[0]
  const covered = decode(initial.terrain)
    .slice(0, start.y)
    .some((row) => row[start.x] === '#')
  const direction = start.x < initial.terrain.width / 2 ? 'right' : 'left'
  const fired = await play(host, {
    kind: 'rocket',
    power: covered ? 100 : 60,
    angle: covered ? 90 : -35,
    direction,
  })
  if (covered)
    assert.equal(fired.hp, 100, 'Le terrier initial doit permettre une ouverture sans dégâts.')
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
  await play(replacement, { kind: 'grenade', power: 10, angle: -90, direction: 'right' })
  const landed = await play(host, { kind: 'jump', direction })
  assert.notEqual(landed.x, start.x)
  if (covered) assert(landed.y < start.y, 'Le hamster doit remonter du terrier.')
  await play(host, { kind: 'pistol', angle: 90, direction: 'left' })
  const end = await send('heartbeat', replacement)
  const flights = [...reports.values()].filter((r) => !r.blast).length
  for (let i = 0; i < 40 && messages.length < end.revision - host.revision + flights + 1; i++)
    await delay(50)
  let latest = host.revision
  const seen = new Set()
  const actions = []
  for (const [topic, payload] of messages) {
    assert(topic.startsWith(prefix))
    const stream = topic.slice(prefix.length)
    const event = validate(streams[stream], JSON.parse(payload))
    assert.equal(event.instanceId, host.instanceId)
    if (stream === 'events') assert.equal(event.revision, ++latest)
    if (event.type === 'trajectory') {
      const report = reports.get(event.revision)
      assert(report, 'Effet sans action associée')
      assert(!report.blast)
      if (report.kind === 'grenade') assert.equal(event.durationMs, physics.fuseMs)
      if (report.kind === 'jump') {
        assert.equal(event.durationMs, 500)
        assert.deepEqual(event.points.at(-1), { x: landed.x, y: landed.y })
      }
    }
    if (event.type === 'actionResolved') {
      const { action, state } = event.data
      const report = reports.get(event.revision)
      assert.equal(action.kind, report.kind)
      assert.deepEqual(action.changedRows, report.changedRows)
      if (action.kind === 'grenade') {
        assert.equal(state.phase, 'resolving')
        assert.equal(Boolean(action.impact), !!report.blast)
        assert.equal(action.damage.length, report.blast ? 1 : 0)
      }
      if (covered && action.kind === 'rocket') assert.deepEqual(action.damage, [])
      assert.deepEqual(state.terrain, report.terrain)
      actions.push(action.kind)
    }
    seen.add(stream)
  }
  assert.deepEqual(
    actions,
    [...reports.values()].map(({ kind }) => kind),
  )
  assert.equal(latest, end.revision)
  assert.deepEqual(seen, new Set(Object.keys(streams)))
  assert.deepEqual(visited, new Set(operations.keys()))
  t.diagnostic('Départ ' + (covered ? 'en terrier' : 'en surface') + ' · ' + actions.join(', '))
  t.diagnostic(visited.size + ' routes, ' + messages.length + ' messages sur ' + seen.size + ' canaux.')
})
