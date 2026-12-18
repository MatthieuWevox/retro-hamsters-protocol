// Source unique des objets sur le fil. Les champs sont obligatoires sauf mention dans optional.
const ref = (name) => ({ $ref: '#/definitions/' + name })
const integer = (minimum = 0, maximum) => ({
  type: 'integer',
  minimum,
  ...(maximum === undefined ? {} : { maximum }),
})
const text = (minLength, maxLength, pattern) => ({
  type: 'string',
  minLength,
  maxLength,
  ...(pattern && { pattern }),
})
const choice = (...values) => ({ type: 'string', enum: values })
const array = (items, maxItems, minItems = 0) => ({ type: 'array', items, minItems, maxItems })
const object = (properties, optional = []) => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
})
const maybe = (type) => ({ anyOf: [type, { type: 'null' }] })
const flag = { type: 'boolean' }
const positive = integer(1)
const clock = integer()
const version = { type: 'integer', const: 2 }
const point = ref('Point')
const seat = ref('Seat')
const hamster = ref('HamsterNumber')
const name = ref('Nickname')
const password = ref('Password')
const base = { version, instanceId: ref('InstanceId'), revision: positive }
const actor = { seat, hamster }
const location = { x: integer(0, 479), y: integer(0, 269) }
const command = { commandId: text(1, 64, '^[a-zA-Z0-9._-]+$'), turnId: positive }
const aim = { direction: choice('left', 'right'), angle: integer(-90, 90) }
const power = integer(10, 100)
const unlimited = { type: 'null' }
const pistolStock = 10
const explosive = {
  damage: positive,
  stock: unlimited,
  minPower: power,
  maxPower: power,
  radius: positive,
}
const credentials = { token: ref('Token') }
const admission = { ...base, gameId: ref('GameId') }
const severity = choice('hit', 'splash', 'fall', 'void', 'suddenDeath')
const codes = [
  'INVALID_REQUEST',
  'TOO_LARGE',
  'RATE_LIMITED',
  'ADAPTER_REQUIRED',
  'SESSION_INVALID',
  'SESSION_AWAY',
  'FORBIDDEN',
  'BAD_PASSWORD',
  'GAME_NOT_FOUND',
  'GAME_FULL',
  'NAME_TAKEN',
  'COLOR_TAKEN',
  'NOT_READY',
  'WRONG_PHASE',
  'NO_VACANCY',
  'SEAT_TAKEN',
  'NOT_YOUR_TURN',
  'STALE_TURN',
  'COMMAND_CONFLICT',
  'BLOCKED',
  'NO_AMMO',
  'BUSY',
  'UNAVAILABLE',
  'INTERNAL',
]
export const definitions = {
  GameId: text(6, 6, '^[0-9]{6}$'),
  InstanceId: text(36, 36, '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  Password: text(4, 4, '^[0-9]{4}$'),
  Token: text(43, 43, '^[a-zA-Z0-9_-]{43}$'),
  Nickname: text(1, 16, '^[^\\u0000-\\u001f\\u007f]+$'),
  Seat: integer(1, 4),
  HamsterNumber: integer(1, 4),
  Color: choice('red', 'blue', 'green', 'white', 'black', 'yellow', 'orange'),
  MapSize: choice('small', 'medium', 'large', 'giant'),
  SpectatorMode: choice('public', 'private'),
  Phase: choice('lobby', 'playing', 'resolving', 'paused', 'finished'),
  Emote: choice('hello', 'wow', 'gg', 'oops'),
  Point: object(location),
  Segment: {
    type: 'array',
    items: [integer(0, 479), integer(1, 480)],
    minItems: 2,
    maxItems: 2,
    additionalItems: false,
  },
  Terrain: object({
    width: integer(1, 480),
    height: integer(1, 270),
    rows: array(array(ref('Segment'), 240), 270, 1),
  }),
  Settings: object({ map: ref('MapSize'), hamsters: integer(1, 4), spectators: ref('SpectatorMode') }),
  MapProfile: object({ size: ref('MapSize'), width: integer(1, 480), height: integer(1, 270) }),
  Wave: object({
    waveRadius: integer(0, 32),
    push: integer(0, 24),
    lift: integer(0, 12),
  }),
  Physics: object({
    version,
    fallHeights: { type: 'integer', const: 4 },
    waveMs: integer(1, 200),
    rocket: ref('Wave'),
    grenade: ref('Wave'),
    fuseMs: integer(500, 6000),
    pistol: object({ recoil: integer(0, 8) }),
  }),
  Rules: object({
    palette: { ...array(ref('Color'), 7, 7), uniqueItems: true },
    maps: array(ref('MapProfile'), 4, 4),
    theme: text(1, 40),
    turnMs: positive,
    heartbeatMs: positive,
    absenceMs: positive,
    emptyMs: positive,
    suddenDeathMs: positive,
    suddenDeathDamage: positive,
    width: integer(1, 9),
    height: integer(2, 24),
    hp: integer(1, 100),
    maxSteps: integer(1, 8),
    climb: positive,
    jumpHeight: integer(1, 90),
    jumpDistance: integer(1, 160),
    fallDamage: positive,
    maxWind: integer(1, 100),
    burrowChance: integer(0, 100),
    defaultWeapon: choice('rocket'),
    pistol: object({ damage: positive, stock: { type: 'integer', const: pistolStock } }),
    rocket: object({ ...explosive, crater: positive }),
    grenade: object({ ...explosive, bounces: integer(0, 10) }),
  }),
  Hamster: object({ number: hamster, ...location, hp: integer(0, 100) }),
  Player: object({
    seat,
    name,
    color: ref('Color'),
    ready: flag,
    connected: flag,
    hamsters: array(ref('Hamster'), 4),
    inventory: object({ rocket: unlimited, grenade: unlimited, pistol: integer(0, pistolStock) }),
  }),
  Turn: object({
    id: positive,
    ...actor,
    wind: integer(-100, 100),
    deadline: maybe(clock),
    remainingMs: clock,
  }),
  Result: { oneOf: [object({ kind: choice('winner'), seat, name }), object({ kind: choice('draw') })] },
  State: object({
    ...admission,
    serverTime: clock,
    phase: ref('Phase'),
    settings: ref('Settings'),
    rules: ref('Rules'),
    host: seat,
    players: array(ref('Player'), 4, 1),
    spectators: integer(),
    order: array(seat, 4, 1),
    terrain: maybe(ref('Terrain')),
    turn: maybe(ref('Turn')),
    elapsedMs: clock,
    pausedSeat: maybe(seat),
    resolutionUntil: maybe(clock),
    result: maybe(ref('Result')),
  }),
  Empty: object({}),
  Resume: object({ resumeId: ref('Token') }, ['resumeId']),
  Create: object({ name }),
  Join: {
    oneOf: [
      object({ name, password }),
      object({ name, password, confirmSeat: seat, instanceId: ref('InstanceId') }),
    ],
  },
  Spectate: object({ password }, ['password']),
  EditSettings: {
    ...object(
      { map: ref('MapSize'), hamsters: integer(1, 4), spectators: ref('SpectatorMode'), password },
      ['map', 'hamsters', 'spectators', 'password'],
    ),
    minProperties: 1,
  },
  EditPlayer: { ...object({ color: ref('Color'), ready: flag }, ['color', 'ready']), minProperties: 1 },
  Action: {
    oneOf: [
      object({ ...command, kind: choice('move'), direction: aim.direction, steps: integer(1, 8) }),
      object({ ...command, kind: choice('pistol'), ...aim }),
      object({ ...command, kind: choice('rocket'), ...aim, power }),
      object({ ...command, kind: choice('grenade'), ...aim, power }),
      object({ ...command, kind: choice('jump'), direction: aim.direction }),
      object({ ...command, kind: choice('pass') }),
    ],
  },
  Social: {
    oneOf: [
      object({ kind: choice('emote'), emote: ref('Emote') }),
      object({ kind: choice('chat'), message: text(1, 120, '^[^\\u0000-\\u001f\\u007f]+$') }),
    ],
  },
  Adapter: object({
    version,
    adapterToken: ref('Token'),
    username: text(35, 35, '^rh_[a-f0-9]{32}$'),
    redisPassword: ref('Token'),
  }),
  Admission: {
    oneOf: [
      object({ ...admission, ...credentials, role: choice('player'), seat, name, password }, [
        'password',
      ]),
      object({
        ...admission,
        ...credentials,
        role: choice('spectator'),
        seat: { type: 'null' },
        name: { type: 'null' },
      }),
    ],
  },
  Access: {
    oneOf: [
      object({ ...admission, role: choice('player'), seat, name }),
      object({
        ...admission,
        role: choice('spectator'),
        seat: { type: 'null' },
        name: { type: 'null' },
      }),
    ],
  },
  Offer: object({ ...admission, seat, name, confirm: { type: 'boolean', const: true } }),
  PrivateCode: object({ password }),
  Ack: object({ ...base, serverTime: clock }),
  ActionAck: object({ ...base, serverTime: clock, commandId: command.commandId, turnId: positive }),
  Problem: object({ version, error: object({ code: choice(...codes), message: text(1, 256) }) }),
  Damage: object({ ...actor, amount: positive, cause: severity }),
  Fall: object({ ...actor, from: point, to: maybe(point) }),
  ActionReport: object({
    ...actor,
    kind: choice('move', 'pass', 'pistol', 'rocket', 'grenade', 'jump'),
    from: point,
    impact: maybe(point),
    changedRows: array(integer(0, 269), 270),
    falls: array(ref('Fall'), 16),
    damage: array(ref('Damage'), 48),
  }),
  GameEvent: object({
    ...base,
    type: choice(
      'created',
      'joined',
      'settingsChanged',
      'playerChanged',
      'presenceChanged',
      'started',
      'actionResolved',
      'turnChanged',
      'paused',
      'resumed',
      'finished',
    ),
    data: object(
      {
        state: ref('State'),
        action: ref('ActionReport'),
        attrition: array(ref('Damage'), 32),
        falls: array(ref('Fall'), 16),
      },
      ['action', 'attrition', 'falls'],
    ),
  }),
  FxEvent: object({
    ...base,
    type: choice('trajectory'),
    points: array(point, 1024, 1),
    durationMs: positive,
  }),
  SocialEvent: object({ ...base, type: choice('social'), seat, content: ref('Social') }),
}
