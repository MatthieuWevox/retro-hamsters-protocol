import { readFile, writeFile } from 'node:fs/promises'
import { compile } from 'json-schema-to-typescript'
import { http } from './http.mjs'
import { definitions } from './model.mjs'

const streams = ['GameEvent', 'FxEvent', 'SocialEvent', 'State']
const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'urn:retro-hamsters:v1',
  title: 'RetroHamstersV1',
  anyOf: streams.map((key) => ({
    $ref: '#/definitions/' + key,
  })),
  definitions,
}
// Forcer l’export des définitions accessibles uniquement par les références OpenAPI.
// Models associe un nom à son type. RetroHamstersV1 décrit la racine du schéma.
const types = await compile(
  {
    type: 'object',
    additionalProperties: false,
    definitions,
    required: Object.keys(definitions),
    properties: Object.fromEntries(
      Object.keys(definitions).map((key) => [key, { $ref: '#/definitions/' + key }]),
    ),
  },
  'Models',
  {
    bannerComment:
      '// Généré à partir de protocol.v1.json. Modifier la source du contrat, puis régénérer.\nexport type RetroHamstersV1 = ' +
      streams.join(' | '),
    unreachableDefinitions: false,
    maxItems: 0,
    style: { singleQuote: true, semi: false, printWidth: 100 },
  },
)
for (const [file, contents] of [
  ['schemas/protocol.v1.json', JSON.stringify(schema, null, 2) + '\n'],
  ['schemas/contract.ts', types],
  ['schemas/openapi.v1.json', JSON.stringify(http, null, 2) + '\n'],
]) {
  if (process.argv.includes('--check')) {
    if ((await readFile(file, 'utf8')) !== contents)
      throw Error('À régénérer avec npm run generate : ' + file)
  } else await writeFile(file, contents)
}
