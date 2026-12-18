// Ce tableau pilote aussi la vérification des échanges réels, sans copier de structures JSON.
const operations = [
  ['physics', 'GET', '/physics', 'Lire les réglages physiques', [], null, { 200: 'Physics' }],
  ['register', 'POST', '/adapters', 'Inscrire un adaptateur', [], 'Empty', { 201: 'Adapter' }, 60],
  ['create', 'POST', '/games', 'Créer le lobby', ['adapter'], 'Create', { 201: 'Admission' }, 60],
  [
    'join',
    'POST',
    '/games/{id}/join',
    'Entrer, obtenir une proposition ou la confirmer',
    ['adapter'],
    'Join',
    { 200: 'Admission', 202: 'Offer' },
    60,
  ],
  [
    'spectate',
    'POST',
    '/games/{id}/spectate',
    'Observer en lecture seule',
    ['adapter'],
    'Spectate',
    { 200: 'Admission' },
    120,
  ],
  [
    'settings',
    'PATCH',
    '/games/{id}/settings',
    'Régler le lobby en tant que créateur',
    ['session'],
    'EditSettings',
    { 200: 'Ack' },
  ],
  [
    'me',
    'PATCH',
    '/games/{id}/me',
    'Choisir sa couleur ou confirmer sa présence au départ',
    ['session'],
    'EditPlayer',
    { 200: 'Ack' },
  ],
  [
    'code',
    'GET',
    '/games/{id}/code',
    'Relire le code en tant que créateur du lobby',
    ['session'],
    null,
    { 200: 'PrivateCode' },
  ],
  [
    'start',
    'POST',
    '/games/{id}/start',
    'Démarrer la manche en tant que créateur',
    ['session'],
    'Empty',
    { 200: 'Ack' },
  ],
  [
    'actions',
    'POST',
    '/games/{id}/actions',
    'Agir pendant son tour',
    ['session'],
    'Action',
    { 200: 'ActionAck' },
  ],
  [
    'social',
    'POST',
    '/games/{id}/social',
    'Envoyer une réaction ou un message entre joueurs',
    ['session'],
    'Social',
    { 200: 'Ack' },
  ],
  [
    'heartbeat',
    'POST',
    '/games/{id}/heartbeat',
    'Confirmer une présence et comparer les révisions',
    ['session'],
    'Empty',
    { 200: 'Ack' },
    2400,
  ],
  [
    'resume',
    'POST',
    '/games/{id}/resume',
    'Reprendre et renouveler sa session',
    ['adapter', 'session'],
    'Resume',
    { 200: 'Admission' },
  ],
  [
    'leave',
    'POST',
    '/games/{id}/leave',
    'Quitter et fermer sa session',
    ['session'],
    'Empty',
    { 200: 'Ack' },
  ],
  [
    'state',
    'GET',
    '/games/{id}/state',
    'Relire la partie en entier',
    ['session'],
    null,
    { 200: 'State' },
  ],
  [
    'access',
    'GET',
    '/games/{id}/access',
    'Vérifier le lien entre session et adaptateur',
    ['adapter', 'session'],
    null,
    { 200: 'Access' },
    12000,
  ],
]
const schema = (name) => ({ $ref: './protocol.v2.json#/definitions/' + name })
const content = (name) => ({ 'application/json': { schema: schema(name) } })
export const http = {
  openapi: '3.1.0',
  info: {
    title: 'Retro Hamsters',
    version: '2.1.0',
    description: 'Transport HTTP de la V2. Les horloges sont exprimées en millisecondes.',
  },
  servers: [{ url: '/api/v2' }],
  components: {
    securitySchemes: {
      adapter: {
        type: 'apiKey',
        in: 'header',
        name: 'X-Adapter-Token',
        description: 'Réservé au processus adaptateur.',
      },
      session: { type: 'http', scheme: 'bearer', description: 'Une session par participant.' },
    },
  },
  paths: {},
}
for (const [operationId, method, path, summary, auth, input, success, rate] of operations) {
  const responses = {}
  for (const [code, model] of Object.entries(success))
    responses[code] = { description: model, content: content(model) }
  responses.default = {
    description: 'Requête refusée ou erreur du service',
    content: content('Problem'),
  }
  http.paths[path] = {
    [method.toLowerCase()]: {
      operationId,
      summary,
      security: auth.length ? [Object.fromEntries(auth.map((name) => [name, []]))] : [],
      ...(path.includes('{id}')
        ? { parameters: [{ name: 'id', in: 'path', required: true, schema: schema('GameId') }] }
        : {}),
      ...(input ? { requestBody: { required: true, content: content(input) } } : {}),
      'x-requests-per-minute': rate ?? 2400,
      'x-rate-limit-group': rate === undefined ? 'common' : operationId,
      responses,
    },
  }
}
