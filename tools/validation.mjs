import { Ajv } from 'ajv'
import { readFile } from 'node:fs/promises'
import schema from '../schemas/protocol.v2.json' with { type: 'json' }

const ajv = new Ajv({ strict: true, allErrors: true }).addSchema(schema)
export const models = Object.keys(schema.definitions)
function ensure(condition, reason) {
  if (!condition) throw new Error(reason)
}
const unique = (array) => new Set(array).size === array.length
const within = ({ x, y }, { width, height }) => x >= 0 && y >= 0 && x < width && y < height

// Ces contraintes relient plusieurs champs. JSON Schema vérifie d'abord les types et les bornes.
export function decode({ width, height, rows }) {
  ensure(rows.length === height, 'Le nombre de lignes diffère de height.')
  return rows.map((segments) => {
    const row = Array(width).fill('.')
    let end = 0
    for (const [x, length] of segments) {
      ensure(x >= end && x + length <= width, 'Segment hors ligne, désordonné ou superposé.')
      end = x + length
      row.fill('#', x, end)
    }
    return row.join('')
  })
}

function checkRules(rules) {
  ensure(
    unique(rules.maps.map((m) => m.size)) &&
      [rules.rocket, rules.grenade].every(({ minPower, maxPower }) => minPower <= maxPower),
    'Catalogue incohérent.',
  )
}

function checkReport({ kind, impact, changedRows }) {
  ensure(unique(changedRows), 'Lignes modifiées en double.')
  if (changedRows.length)
    ensure(
      impact && (kind === 'rocket' || kind === 'grenade'),
      'Le terrain ne change que lors d’une explosion.',
    )
}

function checkState(s) {
  const { players, order, phase, terrain, turn, rules, settings } = s
  ensure(
    players.map((p) => p.seat).join() === order.join() && unique(order),
    'Ordre des équipes incohérent.',
  )
  ensure(s.host === order[0] && unique(players.map((p) => p.color)), 'Créateur ou couleurs incohérents.')
  checkRules(rules)
  ensure((s.result !== null) === (phase === 'finished'), 'Résultat incompatible avec la phase.')
  ensure(
    (s.resolutionUntil !== null) === (phase === 'resolving'),
    'Échéance de résolution incompatible avec la phase.',
  )
  ensure((s.pausedSeat !== null) === (phase === 'paused'), 'Place attendue incompatible avec la phase.')
  if (phase === 'lobby') {
    ensure(
      terrain === null && turn === null && players.every((p) => !p.hamsters.length),
      'Plateau déjà créé dans le lobby.',
    )
    return
  }
  ensure(players.length >= 2 && terrain && turn, 'Plateau, équipes ou tour absent.')
  const map = rules.maps.find((m) => m.size === settings.map)
  ensure(
    map?.width === terrain.width && map.height === terrain.height,
    'Dimensions différentes du profil annoncé.',
  )
  decode(terrain)
  ensure(
    (turn.deadline !== null) === (phase === 'playing') && turn.remainingMs <= rules.turnMs,
    'Horloge incohérente.',
  )
  for (const p of players) {
    ensure(
      p.hamsters.length === settings.hamsters &&
        p.hamsters.every((h, i) => h.number === i + 1 && within(h, terrain) && h.hp <= rules.hp),
      'Numéro, position ou PV incohérents.',
    )
  }
  const active = players.find((p) => p.seat === turn.seat)
  const hamster = active?.hamsters.find((h) => h.number === turn.hamster)
  ensure(hamster && Math.abs(turn.wind) <= rules.maxWind, 'Tour sans acteur valide ou vent excessif.')
  if (phase === 'playing') ensure(active.connected && hamster.hp > 0, 'Acteur indisponible.')
  if (phase === 'paused')
    ensure(
      !active.connected && s.pausedSeat === turn.seat && hamster.hp > 0,
      'Place en pause incohérente.',
    )
  if (s.result) {
    const alive = players.filter((p) => p.hamsters.some((h) => h.hp))
    ensure(
      s.result.kind === 'draw'
        ? alive.length === 0
        : alive.length === 1 && alive[0].seat === s.result.seat && alive[0].name === s.result.name,
      'Résultat incompatible avec les survivants.',
    )
  }
}

export function validate(model, data) {
  ensure(models.includes(model), 'Modèle inconnu. Consulte les définitions de protocol.v2.json.')
  const valid = ajv.getSchema(schema.$id + '#/definitions/' + model)
  if (!valid(data)) throw new Error(model + ' — ' + ajv.errorsText(valid.errors, { separator: ', ' }))
  if (model === 'Terrain') decode(data)
  if (model === 'Rules') checkRules(data)
  if (model === 'ActionReport') checkReport(data)
  if (model === 'State') checkState(data)
  if (model === 'GameEvent') {
    const { state, action } = data.data
    ensure(
      state.instanceId === data.instanceId && state.revision === data.revision,
      'Enveloppe et état de révisions ou instances différentes.',
    )
    ensure(
      (action !== undefined) === (data.type === 'actionResolved'),
      'Rapport incompatible avec le type d’événement.',
    )
    checkState(state)
    if (action) {
      checkReport(action)
      ensure(
        state.terrain && action.changedRows.every((y) => y < state.terrain.height),
        'Lignes modifiées invalides.',
      )
    }
  }
  return data
}

export async function example(name) {
  return JSON.parse(await readFile(new URL('../examples/' + name + '.json', import.meta.url), 'utf8'))
}

export async function examples() {
  const examples = [
    { model: 'Physics', value: await example('physique') },
    { model: 'State', value: await example('etat') },
    { model: 'GameEvent', value: await example('action') },
    { model: 'FxEvent', value: await example('effet') },
    { model: 'GameEvent', value: await example('saut') },
    { model: 'FxEvent', value: await example('effet-saut') },
    ...(await example('echanges')).examples,
    ...(await example('synchronisation')).steps.filter((step) => step.model),
  ]
  const terrain = await example('terrain')
  for (const value of [terrain.before, terrain.after]) examples.push({ model: 'Terrain', value })
  for (const { model, value } of examples) validate(model, value)
  ensure(
    decode(terrain.after).join() === terrain.expected.join(),
    'Terrain reconstruit différent de la référence.',
  )
  return examples
}
