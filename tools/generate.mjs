import { readFile, writeFile } from 'node:fs/promises'
import { compile } from 'json-schema-to-typescript'
import { definitions } from './model.mjs'

const schema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'urn:retro-hamsters:v1',
  title: 'RetroHamstersV1',
  anyOf: ['GameEvent', 'FxEvent', 'SocialEvent', 'State'].map((key) => ({
    $ref: '#/definitions/' + key,
  })),
  definitions,
}
const types = await compile(
  { ...schema, anyOf: Object.keys(definitions).map((key) => ({ $ref: '#/definitions/' + key })) },
  'RetroHamstersV1',
  {
    bannerComment:
      '// Généré à partir de protocol.v1.json. Modifier la source du contrat, puis régénérer.',
    unreachableDefinitions: true,
    maxItems: 0,
    style: { singleQuote: true, semi: false, printWidth: 100 },
  },
)
for (const [file, contents] of [
  ['schemas/protocol.v1.json', JSON.stringify(schema, null, 2) + '\n'],
  ['schemas/contract.ts', types],
]) {
  if (process.argv.includes('--check')) {
    if ((await readFile(file, 'utf8')) !== contents)
      throw Error('À régénérer avec npm run generate : ' + file)
  } else await writeFile(file, contents)
}
