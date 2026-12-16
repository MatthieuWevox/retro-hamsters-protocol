import { validate, example } from './validation.mjs'
import { screen } from './screen.mjs'

const after = process.argv[2] === '--after'
const state = after
  ? validate('GameEvent', await example('action')).data.state
  : validate('State', await example('etat'))
console.log(screen(state))
