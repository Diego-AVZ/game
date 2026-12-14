import { TILE } from '../game/constants.js'
import { steer } from '../game/math.js'
import { isBreakable, isSolid } from './tiles.js'

export function pointSolid(map, x, y) {
  const c = Math.floor(x / TILE)
  const r = Math.floor(y / TILE)
  if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return true
  return isSolid(map.tiles[r * map.cols + c])
}

function circleAabb(cx, cy, cr, x, y, w, h) {
  const nx = Math.max(x, Math.min(cx, x + w))
  const ny = Math.max(y, Math.min(cy, y + h))
  const dx = cx - nx
  const dy = cy - ny
  return dx * dx + dy * dy < cr * cr
}

export function circleSolid(map, x, y, radius) {
  const c0 = Math.floor((x - radius) / TILE)
  const c1 = Math.floor((x + radius) / TILE)
  const r0 = Math.floor((y - radius) / TILE)
  const r1 = Math.floor((y + radius) / TILE)
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (r < 0 || c < 0 || r >= map.rows || c >= map.cols) return true
      if (!isSolid(map.tiles[r * map.cols + c])) continue
      if (circleAabb(x, y, radius, c * TILE, r * TILE, TILE, TILE)) return true
    }
  }
  return false
}

export function breakTiles(map, x, y, radius) {
  const c0 = Math.floor((x - radius) / TILE)
  const c1 = Math.floor((x + radius) / TILE)
  const r0 = Math.floor((y - radius) / TILE)
  const r1 = Math.floor((y + radius) / TILE)
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue
      const i = r * map.cols + c
      if (!isBreakable(map.tiles[i])) continue
      const cx = (c + 0.5) * TILE
      const cy = (r + 0.5) * TILE
      if (Math.hypot(cx - x, cy - y) <= radius + TILE * 0.2) map.tiles[i] = 0
    }
  }
}

export function moveBody(body, ax, ay, speed, dt, map) {
  let vx = 0
  let vy = 0
  // Un poco más pequeño que el dibujo, para no engancharse en las esquinas.
  const radius = Math.max(8, body.radius - 4)
  if ((ax || ay) && speed > 0) {
    const len = Math.hypot(ax, ay) || 1
    vx = (ax / len) * speed
    vy = (ay / len) * speed
    const dx = vx * dt
    const dy = vy * dt
    if (dx && !circleSolid(map, body.x + dx, body.y, radius)) body.x += dx
    else if (dx) {
      const away = dy > 0 ? -1 : 1
      if (!circleSolid(map, body.x, body.y + away * 6, radius) && !circleSolid(map, body.x + dx, body.y + away * 6, radius)) {
        body.y += away * Math.min(6, Math.abs(dx))
        body.x += dx
      }
    }
    if (dy && !circleSolid(map, body.x, body.y + dy, radius)) body.y += dy
    else if (dy) {
      const away = dx > 0 ? -1 : 1
      if (!circleSolid(map, body.x + away * 6, body.y, radius) && !circleSolid(map, body.x + away * 6, body.y + dy, radius)) {
        body.x += away * Math.min(6, Math.abs(dy))
        body.y += dy
      }
    }
    body.body = steer(body.body, Math.atan2(vy, vx), dt * 10)
  }
  body.vx = vx
  body.vy = vy
}

export function separate(tanks, map) {
  for (let n = 0; n < 2; n++) {
    for (let i = 0; i < tanks.length; i++) {
      const a = tanks[i]
      if (!a.alive) continue
      for (let j = i + 1; j < tanks.length; j++) {
        const b = tanks[j]
        if (!b.alive) continue
        let dx = b.x - a.x
        let dy = b.y - a.y
        const d = Math.hypot(dx, dy) || 0.0001
        const min = a.radius + b.radius - 0.5
        if (d >= min) continue
        const push = (min - d) / 2
        const ux = dx / d
        const uy = dy / d
        const ax = a.x - ux * push
        const ay = a.y - uy * push
        const bx = b.x + ux * push
        const by = b.y + uy * push
        if (!circleSolid(map, ax, ay, a.radius)) {
          a.x = ax
          a.y = ay
        }
        if (!circleSolid(map, bx, by, b.radius)) {
          b.x = bx
          b.y = by
        }
      }
    }
  }
}
