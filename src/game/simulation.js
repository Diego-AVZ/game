import { START_LIVES, TANK_R } from './constants.js'
import { steer } from './math.js'
import { PLAYER, TANKS } from '../tanks/catalog.js'
import { decide } from '../tanks/ai.js'
import { breakTiles, moveBody, pointSolid, separate } from '../world/collision.js'
import { parseMap, tileCenter } from '../world/tiles.js'

const BLAST = 76
const TRIGGER = 26

let uid = 1
const nextId = () => uid++

function deg(value, fallback) {
  return ((value ?? fallback) * Math.PI) / 180
}

function makeAi(x, y, angle) {
  return {
    wander: Math.random() * Math.PI * 2,
    stuck: 0,
    lastX: x,
    lastY: y,
    think: 0,
    aim: angle,
    hit: false,
    mineCd: 0.5,
    strafe: Math.random() < 0.5 ? 1 : -1,
    override: 0,
  }
}

function makePlayer(player, spawn) {
  const pos = tileCenter(spawn.c, spawn.r)
  const angle = deg(spawn.a, -90)
  return {
    id: nextId(),
    kind: 'player',
    team: 'player',
    ownerId: player.id,
    slot: player.slot,
    name: player.name,
    x: pos.x,
    y: pos.y,
    spawnX: pos.x,
    spawnY: pos.y,
    spawnA: angle,
    body: angle,
    turret: angle,
    vx: 0,
    vy: 0,
    radius: TANK_R,
    alive: true,
    lives: START_LIVES,
    invuln: 0,
    respawn: 0,
    cooldown: 0,
    mineWait: 0,
    reveal: 0,
    hidden: false,
    stats: PLAYER,
    ai: null,
  }
}

function makeEnemy(spawn) {
  const stats = TANKS[spawn.type]
  if (!stats) {
    throw new Error(`Tanque desconocido "${spawn.type}". Añádelo en src/tanks/catalog.js`)
  }
  const pos = tileCenter(spawn.c, spawn.r)
  const angle = deg(spawn.a, 90)
  return {
    id: nextId(),
    kind: spawn.type,
    team: 'enemy',
    ownerId: null,
    slot: -1,
    name: stats.label,
    x: pos.x,
    y: pos.y,
    spawnX: pos.x,
    spawnY: pos.y,
    spawnA: angle,
    body: angle,
    turret: angle,
    vx: 0,
    vy: 0,
    radius: TANK_R,
    alive: true,
    lives: 1,
    invuln: 0,
    respawn: 0,
    cooldown: 0.35,
    mineWait: 0,
    reveal: 0,
    hidden: !!stats.stealth,
    stats,
    ai: makeAi(pos.x, pos.y, angle),
  }
}

export function createMatch(level, players, missionIndex, missionCount, round) {
  const map = parseMap(level.map)
  const scores = {}
  for (const player of players) scores[player.id] = 0
  return {
    cols: map.width,
    rows: map.height,
    tiles: map.ids,
    missionIndex,
    missionCount,
    missionName: `Misión ${missionIndex + 1}`,
    levelName: level.name,
    briefing: level.tip || '',
    tip: level.tip || '',
    round,
    playerSpawns: level.players,
    enemyTotal: level.enemies.length,
    tanks: [
      ...players.map((player) => makePlayer(player, level.players[player.slot] || level.players[0])),
      ...level.enemies.map(makeEnemy),
    ],
    bullets: [],
    mines: [],
    booms: [],
    sparks: [],
    texts: [],
    scores,
    events: [],
    phase: 'intro',
    phaseTime: 2.35,
    time: 0,
    handed: false,
  }
}

export function addPlayer(sim, player) {
  if (sim.tanks.some((tank) => tank.ownerId === player.id)) return
  const tank = makePlayer(player, sim.playerSpawns[player.slot] || sim.playerSpawns[0])
  tank.invuln = sim.phase === 'play' ? 2 : 0
  sim.tanks.push(tank)
  if (sim.scores[player.id] == null) sim.scores[player.id] = 0
}

export function removePlayer(sim, id) {
  sim.tanks = sim.tanks.filter((tank) => tank.ownerId !== id)
  delete sim.scores[id]
}

export function applyCarry(sim, scores, lives) {
  for (const tank of sim.tanks) {
    if (tank.team !== 'player') continue
    if (scores && scores[tank.ownerId] != null) sim.scores[tank.ownerId] = scores[tank.ownerId]
    if (lives && lives[tank.ownerId] != null) tank.lives = lives[tank.ownerId]
  }
}

function trim(list, max) {
  if (list.length > max) list.splice(0, list.length - max)
}

function ageEffects(sim, dt) {
  for (const boom of sim.booms) boom.age += dt
  for (const spark of sim.sparks) spark.age += dt
  for (const text of sim.texts) text.age += dt
  sim.booms = sim.booms.filter((boom) => boom.age < boom.life)
  sim.sparks = sim.sparks.filter((spark) => spark.age < spark.life)
  sim.texts = sim.texts.filter((text) => text.age < text.life)
  trim(sim.sparks, 24)
  trim(sim.texts, 8)
  trim(sim.booms, 16)
}

function enter(sim, phase) {
  if (sim.phase === phase) return
  sim.phase = phase
  sim.phaseTime = phase === 'win' ? 999 : phase === 'intro' ? 2.35 : 2.5
  if (phase === 'clear' || phase === 'win') sim.events.push({ k: 'clear' })
  if (phase === 'fail') sim.events.push({ k: 'fail' })
}

function damage(sim, tank, ownerId, hurt) {
  if (!tank.alive || tank.invuln > 0) return
  if (hurt?.has(tank.id)) return
  hurt?.add(tank.id)
  tank.alive = false
  tank.hidden = false
  sim.booms.push({ id: nextId(), x: tank.x, y: tank.y, age: 0, life: 0.42, r: 36 })
  sim.events.push({ k: 'die', x: tank.x, y: tank.y })
  if (tank.team === 'player') {
    tank.lives -= 1
    sim.events.push({ k: 'hit' })
    sim.texts.push({
      text: '¡Tocado!',
      x: tank.x,
      y: tank.y - 6,
      age: 0,
      life: 1.05,
      color: '#2f7df0',
    })
    if (tank.lives > 0) tank.respawn = 1.35
    return
  }
  if (ownerId != null && sim.scores[ownerId] != null) {
    const points = tank.stats.points
    sim.scores[ownerId] += points
    sim.texts.push({
      text: `+${points}`,
      x: tank.x,
      y: tank.y - 8,
      age: 0,
      life: 0.8,
      color: '#ffe7a8',
    })
  }
}

function blast(sim, x, y, ownerId) {
  const queue = [{ x, y, ownerId }]
  const blown = new Set()
  const hurt = new Set()
  while (queue.length) {
    const cur = queue.pop()
    sim.booms.push({ id: nextId(), x: cur.x, y: cur.y, age: 0, life: 0.48, r: BLAST })
    sim.events.push({ k: 'boom', x: cur.x, y: cur.y })
    breakTiles(sim, cur.x, cur.y, BLAST)
    for (const tank of sim.tanks) {
      if (!tank.alive || tank.invuln > 0) continue
      if (Math.hypot(tank.x - cur.x, tank.y - cur.y) <= BLAST + tank.radius * 0.35) {
        damage(sim, tank, cur.ownerId, hurt)
      }
    }
    for (const bullet of sim.bullets) {
      if (!bullet.dead && Math.hypot(bullet.x - cur.x, bullet.y - cur.y) <= BLAST) bullet.dead = true
    }
    for (const mine of sim.mines) {
      if (blown.has(mine.id)) continue
      if (Math.hypot(mine.x - cur.x, mine.y - cur.y) <= BLAST) {
        blown.add(mine.id)
        queue.push({ x: mine.x, y: mine.y, ownerId: mine.ownerId })
      }
    }
  }
  if (blown.size) sim.mines = sim.mines.filter((mine) => !blown.has(mine.id))
}

function explodeMine(sim, mine) {
  sim.mines = sim.mines.filter((other) => other.id !== mine.id)
  blast(sim, mine.x, mine.y, mine.ownerId)
}

function tryFire(sim, tank) {
  if (tank.cooldown > 0) return
  let active = 0
  for (const bullet of sim.bullets) {
    if (!bullet.dead && bullet.ownerTankId === tank.id) active++
  }
  if (active >= tank.stats.maxBullets) return
  const angle = tank.turret
  let ox = tank.x + Math.cos(angle) * (tank.radius + 6)
  let oy = tank.y + Math.sin(angle) * (tank.radius + 6)
  if (pointSolid(sim, ox, oy)) {
    ox = tank.x + Math.cos(angle) * (tank.radius + 1)
    oy = tank.y + Math.sin(angle) * (tank.radius + 1)
  }
  if (pointSolid(sim, ox, oy)) return
  const speed = tank.stats.bulletSpeed
  sim.bullets.push({
    id: nextId(),
    x: ox,
    y: oy,
    originX: ox,
    originY: oy,
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    ownerTankId: tank.id,
    ownerId: tank.ownerId,
    team: tank.team,
    bounces: tank.stats.ricochets,
    armed: false,
    rocket: tank.stats.projectile === 'rocket',
    life: 4.2,
    dead: false,
  })
  tank.cooldown = tank.stats.fireCooldown
  if (tank.stats.stealth) tank.reveal = 2.4
  sim.events.push({ k: tank.stats.projectile === 'rocket' ? 'rocket' : 'shoot' })
}

function tryMine(sim, tank) {
  if (tank.mineWait > 0 || tank.stats.maxMines <= 0) return
  let count = 0
  for (const mine of sim.mines) if (mine.ownerTankId === tank.id) count++
  if (count >= tank.stats.maxMines) return
  const back = tank.body + Math.PI
  let x = tank.x + Math.cos(back) * 12
  let y = tank.y + Math.sin(back) * 12
  if (pointSolid(sim, x, y)) {
    x = tank.x
    y = tank.y
  }
  sim.mines.push({
    id: nextId(),
    x,
    y,
    ownerTankId: tank.id,
    ownerId: tank.ownerId,
    fuse: 10,
    arm: 0.55,
    left: false,
  })
  tank.mineWait = tank.team === 'player' ? 0.45 : 0.2
  if (tank.stats.stealth) tank.reveal = 2.4
  sim.events.push({ k: 'mine' })
}

function bounceBullet(sim, bullet, dt) {
  if (bullet.bounces <= 0) {
    bullet.dead = true
    return
  }
  const hitX = pointSolid(sim, bullet.x + bullet.vx * dt, bullet.y)
  const hitY = pointSolid(sim, bullet.x, bullet.y + bullet.vy * dt)
  if (hitX) bullet.vx *= -1
  if (hitY) bullet.vy *= -1
  if (!hitX && !hitY) {
    bullet.vx *= -1
    bullet.vy *= -1
  }
  bullet.bounces -= 1
  bullet.x += bullet.vx * dt
  bullet.y += bullet.vy * dt
  if (pointSolid(sim, bullet.x, bullet.y)) {
    bullet.x += Math.sign(bullet.vx) || 0
    bullet.y += Math.sign(bullet.vy) || 0
    bullet.x += Math.sign(bullet.vx) * 2
    bullet.y += Math.sign(bullet.vy) * 2
  }
  sim.sparks.push({ id: nextId(), x: bullet.x, y: bullet.y, age: 0, life: 0.12 })
  sim.events.push({ k: 'bounce' })
}

function stepBullet(sim, bullet, dt) {
  bullet.life -= dt
  if (bullet.life <= 0) {
    bullet.dead = true
    return
  }
  const nx = bullet.x + bullet.vx * dt
  const ny = bullet.y + bullet.vy * dt
  if (pointSolid(sim, nx, ny)) {
    bounceBullet(sim, bullet, dt)
    return
  }
  bullet.x = nx
  bullet.y = ny
  if (Math.hypot(bullet.x - bullet.originX, bullet.y - bullet.originY) > 20) bullet.armed = true

  for (const mine of sim.mines) {
    if (Math.hypot(bullet.x - mine.x, bullet.y - mine.y) < 13) {
      bullet.dead = true
      explodeMine(sim, mine)
      return
    }
  }

  for (const tank of sim.tanks) {
    if (!tank.alive || tank.invuln > 0) continue
    if (tank.id === bullet.ownerTankId && !bullet.armed) continue
    const reach = tank.radius + 3.5
    if ((tank.x - bullet.x) ** 2 + (tank.y - bullet.y) ** 2 <= reach * reach) {
      bullet.dead = true
      damage(sim, tank, bullet.ownerId, null)
      return
    }
  }

  for (const other of sim.bullets) {
    if (other === bullet || other.dead) continue
    if ((other.x - bullet.x) ** 2 + (other.y - bullet.y) ** 2 < 64) {
      bullet.dead = true
      other.dead = true
      sim.sparks.push({ id: nextId(), x: bullet.x, y: bullet.y, age: 0, life: 0.12 })
      return
    }
  }
}

function mineTriggered(sim, mine) {
  for (const tank of sim.tanks) {
    if (!tank.alive) continue
    const d = Math.hypot(tank.x - mine.x, tank.y - mine.y)
    if (tank.id === mine.ownerTankId && !mine.left) {
      if (d > tank.radius + 10) mine.left = true
      continue
    }
    if (mine.arm <= 0 && d < TRIGGER + tank.radius * 0.15) return true
  }
  return false
}

function revive(tank) {
  tank.alive = true
  tank.x = tank.spawnX
  tank.y = tank.spawnY
  tank.body = tank.spawnA
  tank.turret = tank.spawnA
  tank.vx = 0
  tank.vy = 0
  tank.invuln = 2
  tank.respawn = 0
  tank.hidden = !!tank.stats.stealth
  tank.reveal = 0
}

function checkEnd(sim) {
  const enemies = sim.tanks.some((tank) => tank.team === 'enemy' && tank.alive)
  if (!enemies) {
    enter(sim, sim.missionIndex < sim.missionCount - 1 ? 'clear' : 'win')
    return
  }
  const someone = sim.tanks.some((tank) => tank.team === 'player' && (tank.alive || tank.respawn > 0))
  if (!someone) enter(sim, 'fail')
}

export function tick(sim, dt, inputs) {
  dt = Math.min(Math.max(dt, 0), 0.05)
  sim.time += dt
  ageEffects(sim, dt)

  if (sim.phase === 'intro') {
    sim.phaseTime -= dt
    if (sim.phaseTime <= 0) {
      sim.phase = 'play'
      for (const tank of sim.tanks) {
        if (tank.team === 'player') tank.invuln = 0.7
      }
    }
    return
  }
  if (sim.phase !== 'play') {
    sim.phaseTime = Math.max(0, sim.phaseTime - dt)
    return
  }

  for (const tank of sim.tanks) {
    tank.cooldown = Math.max(0, tank.cooldown - dt)
    tank.mineWait = Math.max(0, tank.mineWait - dt)
    tank.invuln = Math.max(0, tank.invuln - dt)
    if (tank.reveal > 0) tank.reveal -= dt
    tank.hidden = !!(tank.stats.stealth && tank.alive && tank.reveal <= 0)
    if (!tank.alive && tank.respawn > 0) {
      tank.respawn -= dt
      if (tank.respawn <= 0) revive(tank)
    }
  }

  for (const tank of sim.tanks) {
    if (!tank.alive) continue
    if (tank.team === 'player') {
      const input = inputs.get(tank.ownerId)
      if (input && Number.isFinite(input.aim)) tank.turret = input.aim
      moveBody(tank, input?.ax || 0, input?.ay || 0, tank.stats.speed, dt, sim)
      if (input?.shoot) tryFire(sim, tank)
      if (input?.mine) tryMine(sim, tank)
    } else {
      const choice = decide(tank, sim, dt)
      tank.turret = steer(tank.turret, choice.aim ?? tank.turret, tank.stats.turretTurn * dt)
      moveBody(tank, choice.ax || 0, choice.ay || 0, tank.stats.speed, dt, sim)
      if (choice.shoot) tryFire(sim, tank)
      if (choice.mine) tryMine(sim, tank)
    }
  }

  separate(sim.tanks, sim)

  for (const bullet of sim.bullets) {
    if (bullet.dead) continue
    const speed = Math.hypot(bullet.vx, bullet.vy)
    const steps = Math.max(1, Math.ceil((speed * dt) / 6))
    const step = dt / steps
    for (let i = 0; i < steps; i++) {
      if (bullet.dead) break
      stepBullet(sim, bullet, step)
    }
  }
  sim.bullets = sim.bullets.filter((bullet) => !bullet.dead)

  for (const mine of sim.mines) {
    mine.fuse -= dt
    mine.arm -= dt
    mine.hot = mine.fuse <= 0 || mineTriggered(sim, mine)
  }
  for (let guard = 0; guard < 12; guard++) {
    const mine = sim.mines.find((item) => item.hot)
    if (!mine) break
    explodeMine(sim, mine)
  }

  checkEnd(sim)
}

export function drainEvents(sim) {
  return sim.events.splice(0, sim.events.length)
}
