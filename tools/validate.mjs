import { readFile } from 'node:fs/promises'
import { examples, validate, models } from './validation.mjs'

try {
  const args = process.argv.slice(2)
  if (!args.length) {
    console.log((await examples()).length + ' objets fictifs conformes à la V1.')
  } else if (args.length === 1 && args[0] === '--list') {
    console.log(models.join(', '))
  } else if (args.length === 2) {
    let input
    try {
      input = JSON.parse(await readFile(args[1], 'utf8'))
    } catch {
      throw new Error('Fichier illisible ou JSON invalide.')
    }
    validate(args[0], input)
    console.log(args[0] + ' conforme à la V1.')
  } else throw new Error('Usage : npm run validate [-- Modèle fichier.json | -- --list]')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
