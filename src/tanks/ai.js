import { wrap } from '../game/math.js'
import { pointSolid } from '../world/collision.js'

// Cada comportamiento devuelve { ax, ay, aim, shoot, mine }.
// ax/ay es la dirección deseada (-1..1). aim es el ángulo del cañón en radianes.
// Para un enemigo nuevo: escribe una función y regístrala en BEHAVIORS,
// o llama a addBehavior('nombre', fn) desde otro módulo.

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function angleTo(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x)
}

function nearestPlayer(sim, tank) {
  let best = null
  let bestD = Infinity
  for (const other of sim.tanks) {
    if (other.team !== 'player' || !other.alive) continue
    const d = dist(tank, other)
    if (d < bestD) {
      bestD = d
      best = other
    }
  }
  return best
}

function clearShot(sim, a, b) {
  const d = dist(a, b)
  const steps = Math.max(1, Math.ceil(d / 8))
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    if (pointSolid(sim, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false
  }
  return true
}

function aligned(tank, aim, tolerance) {
  return Math.abs(wrap(aim - tank.turret)) < tolerance
}

function noteMove(tank, dt) {
  const ai = tank.ai
  const moved = Math.hypot(tank.x - ai.lastX, tank.y - ai.lastY)
  if (moved < 10 * dt) ai.stuck += dt
  else ai.stuck = 0
  ai.lastX = tank.x
  ai.lastY = tank.y
  if (ai.stuck > 0.45) {
    ai.wander = Math.random() * Math.PI * 2
    ai.stuck = 0
    ai.override = 0.55
  }
  if (ai.override > 0) ai.override -= dt
}

function lead(tank, player) {
  const speed = tank.stats.bulletSpeed || 240
  const dx = player.x - tank.x
  const dy = player.y - tank.y
  const vx = player.vx || 0
  const vy = player.vy || 0
  const a = vx * vx + vy * vy - speed * speed
  const b = 2 * (dx * vx + dy * vy)
  const c = dx * dx + dy * dy
  let t = Math.hypot(dx, dy) / speed
  const disc = b * b - 4 * a * c
  if (disc > 0 && Math.abs(a) > 0.001) {
    const s = Math.sqrt(disc)
    const candidates = [(-b - s) / (2 * a), (-b + s) / (2 * a)].filter((v) => v > 0 && v < 2.5)
    if (candidates.length) t = Math.min(...candidates)
  }
  return Math.atan2(dy + vy * t, dx + vx * t)
}

function shotHitsPlayer(sim, tank, angle) {
  let vx = Math.cos(angle)
  let vy = Math.sin(angle)
  let x = tank.x + vx * 18
  let y = tank.y + vy * 18
  let bounces = tank.stats.ricochets
  for (let i = 0; i < 64; i++) {
    const nx = x + vx * 8
    const ny = y + vy * 8
    for (const other of sim.tanks) {
      if (!other.alive || other.team !== 'player') continue
      if ((nx - other.x) ** 2 + (ny - other.y) ** 2 < (other.radius + 4) ** 2) return i + 1
    }
    if (pointSolid(sim, nx, ny)) {
      if (bounces <= 0) return 0
      bounces -= 1
      const hitX = pointSolid(sim, nx, y)
      const hitY = pointSolid(sim, x, ny)
      if (hitX) vx *= -1
      if (hitY) vy *= -1
      if (!hitX && !hitY) {
        vx *= -1
        vy *= -1
      }
      x += vx * 3
      y += vy * 3
      continue
    }
    x = nx
    y = ny
  }
  return 0
}

function bestAngle(tank, sim, player) {
  const direct = player ? angleTo(tank, player) : tank.turret
  let best = direct
  let bestScore = shotHitsPlayer(sim, tank, direct)
  if (bestScore) return { aim: best, hit: true }
  const steps = tank.stats.ai === 'sniper' ? 24 : 12
  for (let i = 0; i < steps; i++) {
    const angle = -Math.PI + (i * Math.PI * 2) / steps
    const score = shotHitsPlayer(sim, tank, angle)
    if (score && (!bestScore || score < bestScore)) {
      bestScore = score
      best = angle
    }
  }
  return { aim: best, hit: bestScore > 0 }
}

function threat(sim, tank) {
  let best = null
  let bestD = 120
  for (const bullet of sim.bullets) {
    if (bullet.dead || bullet.team === 'enemy') continue
    const d = Math.hypot(bullet.x - tank.x, bullet.y - tank.y)
    if (d > bestD) continue
    const toward = (tank.x - bullet.x) * bullet.vx + (tank.y - bullet.y) * bullet.vy
    if (toward <= 0) continue
    best = bullet
    bestD = d
  }
  return best
}

function dodgeVector(bullet, strafe) {
  const len = Math.hypot(bullet.vx, bullet.vy) || 1
  return { ax: (-bullet.vy / len) * strafe, ay: (bullet.vx / len) * strafe }
}

function stationary(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  ai.think -= dt
  let aim = tank.turret + 0.5
  let shoot = false
  if (player) {
    const see = clearShot(sim, tank, player)
    if (see) {
      aim = angleTo(tank, player)
      ai.hit = true
    } else if (ai.think <= 0) {
      ai.think = 0.65
      const found = bestAngle(tank, sim, player)
      ai.aim = found.aim
      ai.hit = found.hit
      aim = ai.aim
    } else {
      aim = ai.aim
    }
    shoot = !!ai.hit && aligned(tank, aim, see ? 0.22 : 0.16)
  }
  return { ax: 0, ay: 0, aim, shoot, mine: false }
}

function patrol(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  noteMove(tank, dt)
  ai.think -= dt
  if (ai.think <= 0) {
    ai.think = 1.2 + Math.random() * 1.4
    if (!player || Math.random() < 0.65) ai.wander = Math.random() * Math.PI * 2
    if (player && !clearShot(sim, tank, player)) {
      const found = bestAngle(tank, sim, player)
      ai.aim = found.aim
      ai.hit = found.hit
    } else {
      ai.hit = false
    }
  }
  const move = ai.override > 0 ? ai.wander : ai.wander
  let aim = player ? angleTo(tank, player) : tank.turret
  let shoot = false
  if (player && clearShot(sim, tank, player)) {
    shoot = aligned(tank, aim, 0.3)
  } else if (player && ai.hit) {
    aim = ai.aim
    shoot = aligned(tank, aim, 0.18)
  }
  return { ax: Math.cos(move), ay: Math.sin(move), aim, shoot, mine: false }
}

function defensive(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  noteMove(tank, dt)
  const bullet = threat(sim, tank)
  let ax = 0
  let ay = 0
  if (bullet) {
    const dodge = dodgeVector(bullet, ai.strafe)
    ax = dodge.ax
    ay = dodge.ay
  } else if (ai.override > 0 || !player) {
    ax = Math.cos(ai.wander)
    ay = Math.sin(ai.wander)
  } else {
    const ang = angleTo(tank, player)
    const d = dist(tank, player)
    if (d < 170) {
      ax = -Math.cos(ang)
      ay = -Math.sin(ang)
    } else if (d > 310) {
      ax = Math.cos(ang) * 0.55
      ay = Math.sin(ang) * 0.55
    } else {
      ax = -Math.sin(ang)
      ay = Math.cos(ang)
    }
  }
  const aim = player ? angleTo(tank, player) : tank.turret
  const shoot = !!(player && clearShot(sim, tank, player) && aligned(tank, aim, 0.18))
  return { ax, ay, aim, shoot, mine: false }
}

function reckless(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  noteMove(tank, dt)
  ai.mineCd -= dt
  const ang = player ? angleTo(tank, player) : ai.wander
  const move = ai.override > 0 ? ai.wander : ang
  let mine = false
  if (player && ai.mineCd <= 0 && dist(tank, player) < 230) {
    mine = true
    ai.mineCd = tank.stats.mineEvery
  }
  const shoot = !!(player && aligned(tank, ang, 0.45) && (clearShot(sim, tank, player) || dist(tank, player) < 150))
  return { ax: Math.cos(move), ay: Math.sin(move), aim: ang, shoot, mine }
}

function hunter(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  noteMove(tank, dt)
  ai.mineCd -= dt
  const aim = player ? lead(tank, player) : tank.turret
  const move = ai.override > 0 || !player ? ai.wander : aim
  let mine = false
  if (player && tank.stats.maxMines > 0 && ai.mineCd <= 0 && dist(tank, player) < 160) {
    mine = true
    ai.mineCd = tank.stats.mineEvery
  }
  const shoot = !!(player && aligned(tank, aim, 0.34) && (clearShot(sim, tank, player) || dist(tank, player) < 130))
  return { ax: Math.cos(move), ay: Math.sin(move), aim, shoot, mine }
}

function sniper(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  ai.think -= dt
  if (player && ai.think <= 0) {
    ai.think = 0.38
    const found = bestAngle(tank, sim, player)
    ai.aim = found.hit ? found.aim : lead(tank, player)
    ai.hit = found.hit || clearShot(sim, tank, player)
  }
  const aim = player ? ai.aim : tank.turret
  const shoot = !!(player && ai.hit && aligned(tank, aim, 0.12))
  return { ax: 0, ay: 0, aim, shoot, mine: false }
}

function stealth(tank, sim, dt) {
  const choice = hunter(tank, sim, dt)
  if (Math.random() < dt * 0.35) tank.ai.wander = Math.random() * Math.PI * 2
  if (choice.shoot && Math.random() < 0.4) choice.shoot = false
  return choice
}

function elite(tank, sim, dt) {
  const player = nearestPlayer(sim, tank)
  const ai = tank.ai
  noteMove(tank, dt)
  ai.mineCd -= dt
  const bullet = threat(sim, tank)
  const aim = player ? lead(tank, player) : tank.turret
  let ax = 0
  let ay = 0
  if (bullet) {
    const dodge = dodgeVector(bullet, ai.strafe)
    ax = dodge.ax
    ay = dodge.ay
  } else if (ai.override > 0 || !player) {
    ax = Math.cos(ai.wander)
    ay = Math.sin(ai.wander)
  } else if (dist(tank, player) < 130) {
    ax = -Math.cos(aim)
    ay = -Math.sin(aim)
  } else {
    ax = Math.cos(aim)
    ay = Math.sin(aim)
  }
  let mine = false
  if (player && ai.mineCd <= 0 && dist(tank, player) < 170) {
    mine = true
    ai.mineCd = tank.stats.mineEvery
  }
  const shoot = !!(player && clearShot(sim, tank, player) && aligned(tank, aim, 0.2))
  return { ax, ay, aim, shoot, mine }
}

const BEHAVIORS = { stationary, patrol, defensive, reckless, hunter, sniper, stealth, elite }

export function decide(tank, sim, dt) {
  const behavior = BEHAVIORS[tank.stats.ai] || patrol
  return behavior(tank, sim, dt)
}

export function addBehavior(name, fn) {
  BEHAVIORS[name] = fn
}
