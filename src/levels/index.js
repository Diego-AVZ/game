import { MISSIONS } from './missions.js'
import { TANKS } from '../tanks/catalog.js'
import { isSolid, parseMap } from '../world/tiles.js'

export function getMission(index) {
  return MISSIONS[index]
}

export function missionCount() {
  return MISSIONS.length
}

export function validateMissions() {
  const errors = []
  MISSIONS.forEach((level, index) => {
    try {
      const map = parseMap(level.map)
      const check = (spawn, label) => {
        if (spawn.c < 0 || spawn.r < 0 || spawn.c >= map.width || spawn.r >= map.height) {
          throw new Error(`${label} fuera del mapa (${spawn.c}, ${spawn.r})`)
        }
        if (isSolid(map.ids[spawn.r * map.width + spawn.c])) {
          throw new Error(`${label} está dentro de un bloque (${spawn.c}, ${spawn.r})`)
        }
      }
      if (!level.players || level.players.length < 3) throw new Error('hacen falta 3 sitios de jugador')
      level.players.forEach((spawn, n) => check(spawn, `jugador ${n + 1}`))
      if (!level.enemies?.length) throw new Error('no tiene enemigos')
      level.enemies.forEach((spawn, n) => {
        if (!TANKS[spawn.type]) throw new Error(`enemigo desconocido "${spawn.type}"`)
        check(spawn, `enemigo ${n + 1} (${spawn.type})`)
      })
    } catch (error) {
      errors.push(`Misión ${index + 1} (${level.name}): ${error.message}`)
    }
  })
  if (errors.length) throw new Error(errors.join('\n'))
}
