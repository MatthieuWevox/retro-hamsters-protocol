import { test } from 'node:test'
import assert from 'node:assert/strict'
import SwaggerParser from '@apidevtools/swagger-parser'
import { decode, example, examples, validate, models } from '../tools/validation.mjs'
import { http } from '../tools/http.mjs'

test('OpenAPI 3.1, quinze opérations et références locales résolues', async () => {
  const parsed = await SwaggerParser.validate('schemas/openapi.v1.json')
  assert.equal(Object.keys(parsed.paths).length, 15)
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

test('Décodage des deux terrains et remplacement des seules lignes annoncées', async () => {
  for (const [before, after, changedRows] of [
    await example('terrain').then((t) => [t.before, t.after, t.changedRows]),
    await example('action').then(async (e) => [
      (await example('etat')).terrain,
      e.data.state.terrain,
      e.data.action.changedRows,
    ]),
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
  const after = validate('GameEvent', await example('action')).data.state
  const a = screen(before).split('\n'),
    b = screen(after).split('\n')
  for (const lines of [a, b]) {
    assert.equal(lines.length, 24)
    assert.ok(lines.every((row) => /^[ -~]{40}$/.test(row)))
    assert.equal(lines.slice(4, 19).join('').split('@').length, 2)
  }
  assert.notDeepEqual(a.slice(4, 19), b.slice(4, 19))
  assert.match(a[20], /R=3/)
  assert.match(b[20], /R=2/)
  // Les deux utilisateurs se projettent dans la même case sur un petit écran.
  const second = before.players[1].hamsters[0]
  second.x = before.players[0].hamsters[0].x + 1
  assert.match(screen(before).split('\n').slice(4, 19).join(''), /@/)
})
