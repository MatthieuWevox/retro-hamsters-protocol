import { validate, example } from './validation.mjs'
import { screen } from './screen.mjs'

const event = { '--jump': 'saut', '--after': 'action' }[process.argv[2]]
const state = event
  ? validate('GameEvent', await example(event)).data.state
  : validate('State', await example('etat'))
console.log(screen(state))
