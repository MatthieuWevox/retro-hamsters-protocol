import { decode } from './validation.mjs'

// Exemple de projection hors ligne. Les seules entrées sont les valeurs d'un State
// validé. La réduction de résolution ne modifie jamais les coordonnées de jeu.
export function screen(state) {
  const { turn, terrain, phase, players, result } = state
  const w = 38,
    h = 15
  const line = (text) => '|' + text.padEnd(w, ' ').slice(0, w) + '|'
  const border = '+' + '-'.repeat(w) + '+'
  const grid = Array.from({ length: h }, () => Array(w).fill(' '))
  const col = (x) => Math.floor((x * w) / terrain.width)
  const row = (y) => Math.floor((y * h) / terrain.height)
  if (terrain) {
    // Conserver les supports minces, puis superposer les personnages.
    for (const [y, cells] of decode(terrain).entries()) {
      for (let x = 0; x < cells.length; x++) if (cells[x] === '#') grid[row(y)][col(x)] = '#'
    }
    for (const team of players) {
      for (const unit of team.hamsters) {
        if (unit.hp === 0) continue
        const x = col(unit.x),
          y = row(unit.y)
        const active = team.seat === turn.seat && unit.number === turn.hamster && !result
        const previous = grid[y][x]
        if (active) grid[y][x] = '@'
        else if (previous !== '@')
          grid[y][x] = previous === ' ' || previous === '#' ? String(team.seat) : '+'
      }
    }
  }
  const status = {
    lobby: 'Salon',
    playing: 'En jeu',
    resolving: 'Resolution',
    paused: 'Pause',
    finished: result?.kind === 'winner' ? 'Victoire E' + result.seat : 'Egalite',
  }[phase]
  const actor = turn && !result ? '   Tour ' + turn.id + '   E' + turn.seat + '.' + turn.hamster : ''
  const jump = phase === 'playing' ? '  SAUT < >' : ''
  const clock =
    turn && !result
      ? Math.ceil(turn.remainingMs / 1000) + 's  Vent ' + turn.wind + '  R/G illimites' + jump
      : ''
  const teams = players.map((team) => {
    const hp = team.hamsters.map((unit) => unit.number + '=' + unit.hp).join(' ')
    const info = terrain
      ? 'PV ' + hp + '  P=' + team.inventory.pistol
      : team.ready
        ? 'Pret'
        : 'En attente'
    return 'E' + team.seat + ' ' + info + (team.connected ? '' : ' -')
  })
  return [
    line('RETRO HAMSTERS   V2   @ actif   # sol'),
    line(status + actor),
    line(clock),
    border,
    ...grid.map((cells) => line(cells.join(''))),
    border,
    ...Array.from({ length: 4 }, (_, i) => line(teams[i] ?? '')),
  ].join('\n')
}
