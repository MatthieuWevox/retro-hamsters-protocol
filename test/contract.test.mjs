import { test } from 'node:test'
import assert from 'node:assert/strict'
import SwaggerParser from '@apidevtools/swagger-parser'
import { decode, example, examples, validate, models } from '../tools/validation.mjs'
import { http } from '../tools/http.mjs'

test('OpenAPI 3.1, seize opérations et références locales résolues', async () => {
  const parsed = await SwaggerParser.validate('schemas/openapi.v2.json')
  assert.equal(parsed.servers[0].url, '/api/v2')
  assert.equal(Object.keys(parsed.paths).length, 16)
  const covered = new Set((await examples()).map((e) => e.model))
  for (const methods of Object.values(http.paths)) {
    for (const op of Object.values(methods)) {
      for (const doc of [op.requestBody, ...Object.values(op.responses)].filter(Boolean)) {
        const key = doc.content['application/json'].schema.$ref.split('/').at(-1)
        assert(models.includes(key) && covered.has(key), 'Exemple manquant pour ' + key)
      }
    }
  }
})

test('Exemples complets, y compris les trois canaux', async () => {
  const checked = await examples()
  assert(checked.length >= 40)
  const event = await example('action'),
    effect = await example('effet')
  assert.equal(event.revision, effect.revision)
  assert.equal(event.instanceId, effect.instanceId)
  assert.deepEqual(event.data.action.impact, effect.points.at(-1))
})

test('Décodage et ouverture du terrier en remplaçant les seules lignes annoncées', async () => {
  const { data: jump } = await example('saut')
  const { data: rocket } = await example('action')
  for (const [before, after, changedRows] of [
    await example('terrain').then((t) => [t.before, t.after, t.changedRows]),
    [(await example('etat')).terrain, rocket.state.terrain, rocket.action.changedRows],
    [rocket.state.terrain, jump.state.terrain, jump.action.changedRows],
  ]) {
    const old = decode(before),
      now = decode(after)
    assert.deepEqual(
      now.flatMap((row, y) => (row === old[y] ? [] : [y])),
      changedRows,
    )
    for (const y of changedRows) before.rows[y] = after.rows[y]
    assert.deepEqual(before, after)
  }
  const t = await example('terrain')
  assert.deepEqual(decode(t.after), t.expected)
})

test('Ouverture du terrier puis saut au tour suivant de cette équipe', async () => {
  const initial = await example('etat')
  const { data: rocket } = await example('action')
  const { data: jump, revision } = await example('saut')
  const effect = await example('effet-saut')
  const { examples: messages } = await example('echanges')
  const { value: command } = messages.find(
    ({ model, value }) => model === 'Action' && value.kind === 'rocket',
  )
  assert.equal(command.turnId, initial.turn.id)
  assert.equal(command.power, 100)
  assert.equal(command.angle, 90)
  assert.equal(rocket.action.kind, 'rocket')
  assert.deepEqual(rocket.action.damage, [])
  const { x: startX, y: startY } = rocket.action.from
  const covered = (state) =>
    decode(state.terrain)
      .slice(0, startY)
      .some((row) => row[startX] === '#')
  assert(covered(initial))
  assert(!covered(rocket.state))
  assert.equal(rocket.state.revision, initial.revision + 1)
  assert.equal(rocket.state.phase, 'resolving')
  assert.equal(jump.action.kind, 'jump')
  assert.equal(jump.state.turn.id, initial.turn.id + 2)
  assert.equal(jump.state.phase, 'playing')
  assert.equal(effect.revision, revision)
  assert.equal(effect.instanceId, jump.state.instanceId)
  assert.deepEqual(effect.points[0], jump.action.from)
  const { x, y } = jump.state.players[0].hamsters[0]
  assert.deepEqual(effect.points.at(-1), { x, y })
  assert(y < jump.action.from.y)
  for (const [state, action] of [
    [initial, rocket.action],
    [rocket.state, jump.action],
  ]) {
    const { x, y } = state.players[0].hamsters[0]
    assert.deepEqual(action.from, { x, y })
  }
  for (const state of [initial, rocket.state, jump.state]) {
    assert.equal(state.players[0].hamsters[0].hp, 100)
    for (const team of state.players)
      assert.deepEqual(team.inventory, { rocket: null, grenade: null, pistol: 10 })
  }
})

test('Une explosion proche de la paroi blesse encore le hamster du terrier', async () => {
  const { data: opening } = await example('action')
  const { examples: messages } = await example('echanges')
  const { value: close } = messages.find(({ model }) => model === 'ActionReport')
  assert.equal(close.kind, 'rocket')
  assert.deepEqual(close.from, opening.action.from)
  assert.deepEqual(close.damage, [
    { seat: close.seat, hamster: close.hamster, amount: 47, cause: 'splash' },
  ])
  assert.equal(close.falls[0].from.x, close.from.x - 1)
  assert.equal(close.falls[0].to.y - close.from.y, 2)
})

test('Seule la détonation de la grenade peut modifier les lignes du terrain', async () => {
  const { examples: messages } = await example('echanges')
  const [launch, blast] = messages
    .filter((m) => m.model === 'ActionReport' && m.value.kind === 'grenade')
    .map((m) => m.value)
  assert.deepEqual(launch.from, blast.from)
  assert.equal(launch.impact, null)
  assert.deepEqual(launch.damage, [])
  assert.deepEqual(launch.changedRows, [])
  assert(blast.impact && blast.damage[0].cause === 'splash')
  assert.deepEqual(blast.changedRows, [45, 46, 47, 48, 49, 50, 51, 52, 53])
  validate('ActionReport', blast)
  validate('ActionReport', { ...blast, changedRows: [] })
  assert.throws(() => validate('ActionReport', { ...launch, changedRows: [45] }))
  assert.throws(() => validate('ActionReport', { ...blast, kind: 'pistol' }))
  assert.throws(() => validate('ActionReport', { ...blast, changedRows: [45, 45] }))
})

test('V2 stricte, inventaire, puissance, saut et bornes du catalogue', async () => {
  const state = await example('etat')
  const { rules, turn, players } = state
  const actions = (await examples()).filter(({ model }) => model === 'Action').map(({ value }) => value)
  assert.deepEqual(actions.map((a) => a.kind).sort(), [
    'grenade',
    'jump',
    'move',
    'pass',
    'pistol',
    'rocket',
  ])
  const grenade = actions.find((a) => a.kind === 'grenade')
  const jump = actions.find((a) => a.kind === 'jump')
  const player = players[0]
  const event = await example('saut')
  validate('Player', { ...player, inventory: { ...player.inventory, pistol: 0 } })
  validate('Rules', { ...rules, burrowChance: 0 })
  validate('Rules', { ...rules, burrowChance: 100 })
  validate('ActionReport', { ...event.data.action, kind: 'grenade' })
  for (const [model, value] of [
    ['State', { ...state, version: 1 }],
    ['State', { ...state, turn: { ...turn, canDig: true } }],
    ['GameEvent', { ...event, version: 1 }],
    [
      'GameEvent',
      { ...event, data: { ...event.data, action: { ...event.data.action, changedRows: [48] } } },
    ],
    ['ActionReport', { ...event.data.action, kind: 'grenade', changedRows: [48] }],
    ['Rules', { ...rules, jumpHeight: 0 }],
    ['Rules', { ...rules, jumpHeight: 91 }],
    ['Rules', { ...rules, jumpDistance: 161 }],
    ['Rules', { ...rules, grenade: { ...rules.grenade, bounces: 11 } }],
    ['Rules', { ...rules, jumpDistance: -1 }],
    ['Rules', { ...rules, grenade: { ...rules.grenade, crater: 9 } }],
    ['Rules', { ...rules, defaultWeapon: 'pistol' }],
    ['Rules', { ...rules, pistol: { ...rules.pistol, stock: null } }],
    ['Rules', { ...rules, burrowChance: -1 }],
    ['Rules', { ...rules, burrowChance: 101 }],
    ['Rules', { ...rules, burrowChance: 0.1 }],
    [
      'State',
      { ...state, rules: { ...rules, grenade: { ...rules.grenade, minPower: 70, maxPower: 60 } } },
    ],
    ['Player', { ...player, inventory: { pistol: null, rocket: 3 } }],
    ...[{ rocket: 0 }, { grenade: 3 }, { pistol: null }, { pistol: -1 }, { pistol: 11 }].map(
      (change) => ['Player', { ...player, inventory: { ...player.inventory, ...change } }],
    ),
    ['Action', { ...grenade, power: 9 }],
    ['Action', { ...grenade, power: 101 }],
    ['Action', { ...grenade, power: undefined }],
    ['Action', { kind: 'dig', commandId: 'refus', turnId: 1 }],
    ['Action', { ...jump, direction: undefined }],
    ['Action', { ...jump, steps: 1 }],
    ['Action', { ...jump, power: 30 }],
  ])
    assert.throws(() => validate(model, value), Error)
})

test('Mise en tampon, trou de révision et perte terminale détectée par heartbeat', async () => {
  const scenario = await example('synchronisation')
  const pending = new Map()
  let latest
  for (const step of scenario.steps) {
    const { operation, value, expected } = step
    if (operation === 'event') {
      assert.equal(scenario.channel, 'rh:game:' + value.instanceId + ':events')
      pending.set(value.revision, value)
      if (!latest) {
        assert.equal(expected, 'buffer')
        continue
      }
      assert.equal(latest.revision, expected.keepRevision)
      assert(expected.requestState)
      assert.deepEqual(
        Array.from({ length: value.revision - latest.revision - 1 }, (_, i) => latest.revision + i + 1),
        expected.missing,
      )
    } else if (operation === 'state') {
      latest = value
      const discard = [],
        apply = []
      for (const revision of [...pending.keys()].sort((a, b) => a - b)) {
        if (revision <= latest.revision) discard.push(revision)
        else {
          assert.equal(revision, latest.revision + 1)
          latest = pending.get(revision).data.state
          apply.push(revision)
        }
        pending.delete(revision)
      }
      const readyBySeat = Object.fromEntries(latest.players.map((p) => [p.seat, p.ready]))
      assert.deepEqual({ revision: latest.revision, discard, apply, readyBySeat }, expected)
    } else if (operation === 'heartbeat') {
      assert.deepEqual(
        { keepRevision: latest.revision, requestState: value.revision > latest.revision },
        expected,
      )
    }
  }
  assert.equal(latest.revision, 16)
})

test('Zéros, bornes et identifiants de commande, variantes incompatibles et champs privés', async () => {
  validate('GameId', '000001')
  validate('Password', '0000')
  const rocket = {
    kind: 'rocket',
    turnId: 1,
    commandId: 'A-1',
    power: 100,
    direction: 'right',
    angle: -90,
  }
  validate('Action', rocket)
  for (const [model, value] of [
    ['Password', 12],
    ['GameId', '12345'],
    ['GameId', 123456],
    ['Join', { name: 'Sam', password: '0000', confirmSeat: 1 }],
    ['Action', { ...rocket, power: 101 }],
    ['Action', { ...rocket, angle: 0.1 }],
    ['Action', { ...rocket, seat: 2 }],
    ['Action', { ...rocket, commandId: '' }],
    ['Action', { ...rocket, kind: 'pistol' }],
    ['EditPlayer', {}],
    ['State', { ...(await example('etat')), password: '0000' }],
    ['Terrain', { width: 4, height: 1, rows: [[[2, 3]]] }],
    [
      'Terrain',
      {
        width: 4,
        height: 1,
        rows: [
          [
            [0, 3],
            [2, 1],
          ],
        ],
      },
    ],
    ['Terrain', { width: 1, height: 2, rows: [[]] }],
    ['GameEvent', { ...(await example('action')), revision: 14 }],
    ['GameEvent', { ...(await example('action')), type: 'joined' }],
  ])
    assert.throws(() => validate(model, value), Error)
})

test('projection fictive sur 40 colonnes et 24 lignes après déformation du terrain', async () => {
  const { screen } = await import('../tools/screen.mjs')
  const before = validate('State', await example('etat'))
  const crater = validate('GameEvent', await example('action')).data.state
  const after = validate('GameEvent', await example('saut')).data.state
  const a = screen(before).split('\n'),
    b = screen(after).split('\n')
  for (const lines of [a, screen(crater).split('\n'), b]) {
    assert.match(lines[2], /R\/G illimites/)
    assert.match(lines[20], /PV 1=100  P=10/)
    assert.equal(lines.length, 24)
    assert.ok(lines.every((row) => /^[ -~]{40}$/.test(row)))
    assert.equal(lines.slice(4, 19).join('').split('@').length, 2)
  }
  assert.notDeepEqual(a.slice(4, 19), b.slice(4, 19))
  assert.match(a[2], /SAUT/)
  assert.doesNotMatch(screen(crater), /SAUT/)
  before.players[0].inventory.pistol = 0
  assert.match(screen(before), /P=0/)
  before.phase = 'paused'
  assert.doesNotMatch(screen(before), /SAUT/)
  // Les deux utilisateurs se projettent dans la même case sur un petit écran.
  const second = before.players[1].hamsters[0]
  second.x = before.players[0].hamsters[0].x + 1
  second.y = before.players[0].hamsters[0].y
  assert.match(screen(before).split('\n').slice(4, 19).join(''), /@/)
})

test('paramètres bornés, souffle désactivable, seuil de chute commun', async () => {
  const physics = await example('physique')
  assert.equal(physics.rocket.waveRadius, 9)
  assert.equal(physics.grenade.waveRadius, 11)
  validate('Physics', { ...physics, rocket: { ...physics.rocket, waveRadius: 0 } })
  for (const change of [
    { fallHeights: 3 },
    { pistol: { recoil: 9 } },
    { fuseMs: 6001 },
    { fuseMs: 0 },
    { grenade: { ...physics.grenade, push: -1 } },
  ]) {
    assert.throws(() => validate('Physics', { ...physics, ...change }))
  }
})
