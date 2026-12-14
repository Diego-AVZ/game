import { PLAYERS, TILE } from '../game/constants.js'
import { TANKS } from '../tanks/catalog.js'
import { decodeTiles } from '../world/tiles.js'

// Cámara un poco picada: el suelo se aplasta y la altura se ve.
const CAM = {
  tilt: 0.76,
  shear: 0.55,
  padX: 56,
  padTop: 64,
  padBot: 42,
  margin: 28,
  drop: 20,
}

function hash(n) {
  let x = n | 0
  x = Math.imul(x ^ (x >>> 16), 2246822507)
  x = Math.imul(x ^ (x >>> 13), 3266489909)
  return (x ^ (x >>> 16)) >>> 0
}

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16)
  const ch = (shift) => Math.max(0, Math.min(255, ((n >> shift) & 255) + amt))
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`
}

function project(x, y, z = 0) {
  return {
    x: CAM.padX + x + z * CAM.shear,
    y: CAM.padTop + y * CAM.tilt - z,
  }
}

function unproject(sx, sy) {
  return {
    x: sx - CAM.padX,
    y: (sy - CAM.padTop) / CAM.tilt,
  }
}

function layout(cols, rows) {
  const worldW = cols * TILE
  const worldH = rows * TILE
  return {
    worldW,
    worldH,
    viewW: CAM.padX + worldW + CAM.margin + 36,
    viewH: CAM.padTop + worldH * CAM.tilt + CAM.padBot,
  }
}

function poly(ctx, pts) {
  ctx.beginPath()
  ctx.moveTo(pts[0].x, pts[0].y)
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
  ctx.closePath()
}

function area(pts) {
  let sum = 0
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const q = pts[(i + 1) % pts.length]
    sum += p.x * q.y - q.x * p.y
  }
  return sum
}

function drawPrism(ctx, foot, z0, z1, palette) {
  const at = (p, z) => project(p.x, p.y, z)
  const [nw, ne, se, sw] = foot
  const faces = [
    { pts: [at(sw, z0), at(se, z0), at(se, z1), at(sw, z1)], color: palette.front },
    { pts: [at(ne, z0), at(nw, z0), at(nw, z1), at(ne, z1)], color: palette.back },
    { pts: [at(nw, z0), at(sw, z0), at(sw, z1), at(nw, z1)], color: palette.side },
    { pts: [at(se, z0), at(ne, z0), at(ne, z1), at(se, z1)], color: palette.east },
  ]
  const visible = faces.filter((face) => area(face.pts) < 0)
  visible.sort((a, b) => {
    const ay = (a.pts[0].y + a.pts[2].y) / 2
    const by = (b.pts[0].y + b.pts[2].y) / 2
    return ay - by
  })
  for (const face of visible) {
    poly(ctx, face.pts)
    ctx.fillStyle = face.color
    ctx.fill()
  }
  const top = [at(nw, z1), at(ne, z1), at(se, z1), at(sw, z1)]
  poly(ctx, top)
  ctx.fillStyle = palette.top
  ctx.fill()
  if (palette.grain) {
    ctx.save()
    ctx.clip()
    ctx.strokeStyle = palette.grain
    ctx.lineWidth = 1
    for (let i = 1; i <= 3; i++) {
      const t = (0.2 * i + ((palette.seed || 0) % 5) * 0.03) % 0.86
      ctx.beginPath()
      ctx.moveTo(top[0].x + (top[1].x - top[0].x) * t, top[0].y + (top[1].y - top[0].y) * t)
      ctx.lineTo(top[3].x + (top[2].x - top[3].x) * t, top[3].y + (top[2].y - top[3].y) * t)
      ctx.stroke()
    }
    ctx.restore()
  }
  ctx.strokeStyle = palette.edge || 'rgba(90, 48, 16, 0.28)'
  ctx.lineWidth = 1
  ctx.stroke()
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

function screenAngle(angle) {
  return Math.atan2(Math.sin(angle) * CAM.tilt, Math.cos(angle))
}

function footOf(x, y, w, h) {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ]
}

function paint(top, front, side, back) {
  return {
    top,
    front,
    side,
    east: back,
    back,
    edge: 'rgba(70, 40, 16, 0.35)',
  }
}

const WOOD = paint('#f2c56a', '#d49234', '#b67224', '#8a5014')
const CORK = paint('#f6a8bc', '#e27896', '#cc5e80', '#b04868')
const WALL = paint('#c48a48', '#9a6428', '#7e4c1c', '#5c3414')
const TABLE = paint('#e2c08a', '#b07a40', '#966432', '#744818')

function drawCylinder(ctx, x, y, radius, z0, z1, side, top) {
  const a = project(x, y, z1)
  const b = project(x, y, z0)
  const ry = Math.max(1.4, radius * CAM.tilt)
  ctx.fillStyle = side
  ctx.beginPath()
  ctx.ellipse(a.x, a.y, radius, ry, 0, Math.PI, 0, true)
  ctx.ellipse(b.x, b.y, radius, ry, 0, 0, Math.PI, false)
  ctx.fill()
  ctx.fillStyle = top
  ctx.beginPath()
  ctx.ellipse(a.x, a.y, radius, ry, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(40, 24, 10, 0.28)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = 'rgba(255,255,255,0.34)'
  ctx.beginPath()
  ctx.ellipse(a.x - radius * 0.26, a.y - ry * 0.3, radius * 0.32, ry * 0.2, -0.5, 0, Math.PI * 2)
  ctx.fill()
}

function drawFloor(ctx, worldW, worldH) {
  const m = CAM.margin
  const cx = project(worldW / 2, worldH / 2, 0)
  ctx.fillStyle = 'rgba(72, 36, 12, 0.2)'
  ctx.beginPath()
  ctx.ellipse(cx.x, cx.y + 16, worldW * 0.46, worldH * CAM.tilt * 0.4, 0, 0, Math.PI * 2)
  ctx.fill()

  drawPrism(ctx, footOf(-m, -m, worldW + m * 2, worldH + m * 2), -CAM.drop, 0, TABLE)

  const plankH = 28
  for (let y = 0, row = 0; y < worldH; y += plankH, row++) {
    const h = Math.min(plankH, worldH - y)
    const tone = ['#f8e7cc', '#f1d7b0', '#e9cfa6', '#f6e3c4'][row % 4]
    const top = [
      project(0, y, 0.6),
      project(worldW, y, 0.6),
      project(worldW, y + h, 0.6),
      project(0, y + h, 0.6),
    ]
    poly(ctx, top)
    ctx.fillStyle = tone
    ctx.fill()
    ctx.strokeStyle = 'rgba(128, 78, 32, 0.55)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(top[3].x, top[3].y)
    ctx.lineTo(top[2].x, top[2].y)
    ctx.stroke()

    const shift = (row % 2) * 64
    ctx.strokeStyle = 'rgba(120, 74, 32, 0.32)'
    for (let x = shift; x < worldW; x += 132) {
      if (x < 8) continue
      const a = project(x, y + 1.5, 0.7)
      const b = project(x, y + h - 1.5, 0.7)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }
    const knot = hash(row * 97 + 3)
    if (knot % 3 === 0) {
      const kx = 30 + (knot % (worldW - 60))
      const p = project(kx, y + h * 0.55, 0.8)
      ctx.fillStyle = 'rgba(150, 96, 42, 0.28)'
      ctx.beginPath()
      ctx.ellipse(p.x, p.y, 3.2, 2.1, 0.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const rim = [
    project(3, 3, 1.2),
    project(worldW - 3, 3, 1.2),
    project(worldW - 3, worldH - 3, 1.2),
    project(3, worldH - 3, 1.2),
  ]
  ctx.save()
  poly(ctx, rim)
  ctx.clip()
  const bands = [
    [project(0, 0, 1), project(0, 34, 1)],
    [project(0, worldH, 1), project(0, worldH - 28, 1)],
    [project(0, 0, 1), project(26, 0, 1)],
    [project(worldW, 0, 1), project(worldW - 26, 0, 1)],
  ]
  for (const [from, to] of bands) {
    const g = ctx.createLinearGradient(from.x, from.y, to.x, to.y)
    g.addColorStop(0, 'rgba(92, 52, 18, 0.16)')
    g.addColorStop(1, 'rgba(92, 52, 18, 0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 4000, 4000)
  }
  ctx.restore()
}

function drawCrate(ctx, x, y, w, h, id) {
  const cork = id === 2
  const gap = 2.2
  const height = cork ? 20 : 30
  const foot = footOf(x + gap, y + gap, w - gap * 2, h - gap * 2)
  const base = cork ? CORK : WOOD
  const n = hash(x * 3 + y * 17)
  const palette = {
    ...base,
    top: shade(base.top, (n % 7) - 3),
    grain: cork ? null : 'rgba(120, 72, 28, 0.2)',
    seed: n,
  }
  const shadow = project(x + w / 2, y + h * 0.72, 0)
  ctx.fillStyle = 'rgba(60, 28, 8, 0.3)'
  ctx.beginPath()
  ctx.ellipse(shadow.x + 3, shadow.y + 4, w * 0.36, h * CAM.tilt * 0.18, 0, 0, Math.PI * 2)
  ctx.fill()
  drawPrism(ctx, foot, 0, height, palette)
  if (!cork) return
  const dots = Math.max(3, Math.round((w * h) / 700))
  ctx.save()
  poly(ctx, foot.map((p) => project(p.x, p.y, height - 0.2)))
  ctx.clip()
  ctx.fillStyle = 'rgba(150, 48, 72, 0.5)'
  for (let i = 0; i < dots; i++) {
    const k = hash(n + i * 19)
    const px = x + gap + 6 + (k % Math.max(8, w - gap * 2 - 12))
    const py = y + gap + 6 + ((k >> 8) % Math.max(8, h - gap * 2 - 12))
    const dot = project(px, py, height)
    ctx.beginPath()
    ctx.arc(dot.x, dot.y, 1.4, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.restore()
}

function drawFrame(ctx, worldW, worldH) {
  const t = TILE - 8
  const rail = { ...WALL, grain: 'rgba(110, 64, 24, 0.16)', seed: 2 }
  const cap = paint('#e8c078', '#c48a40', '#a66e2c', '#7a4c18')
  const overlap = 14
  const beams = [
    [2, 2 + t - overlap, t, worldH - 4 - 2 * t + overlap * 2],
    [worldW - t - 2, 2 + t - overlap, t, worldH - 4 - 2 * t + overlap * 2],
    [2, 2, worldW - 4, t],
    [2, worldH - t - 2, worldW - 4, t],
  ]
  for (const [x, y, w, h] of beams) {
    drawPrism(ctx, footOf(x, y, w, h), 0, 18, rail)
    drawPrism(ctx, footOf(x + 4, y + 4, w - 8, h - 8), 18, 26, cap)
  }
}

function drawTreads(ctx, lit) {
  for (const y of [-16.5, 9.2]) {
    ctx.fillStyle = lit ? '#2c2622' : '#14110e'
    roundRect(ctx, -19, y, 38, 8, 2.5)
    ctx.fill()
    if (!lit) continue
    ctx.fillStyle = '#4a423a'
    roundRect(ctx, -19, y - 1.6, 38, 6, 2.5)
    ctx.fill()
    ctx.fillStyle = '#161310'
    for (let i = -15; i <= 15; i += 4.4) ctx.fillRect(i, y - 0.2, 1.7, 5.4)
  }
}

function drawHull(ctx, color, lit) {
  ctx.fillStyle = lit ? color : shade(color, -55)
  roundRect(ctx, -14, -8.4, 29, 17, 5)
  ctx.fill()
  if (!lit) return
  ctx.fillStyle = 'rgba(255,255,255,0.24)'
  roundRect(ctx, -8, -6.6, 11, 4, 2)
  ctx.fill()
}

function drawTank(ctx, tank) {
  if (!tank.alive) return
  const player = tank.team === 'player' ? PLAYERS[tank.slot] || PLAYERS[0] : null
  const stats = tank.kind !== 'player' ? TANKS[tank.kind] : null
  const color = player?.color || stats?.color || '#888888'
  const rocket = stats?.projectile === 'rocket'
  const blink = tank.inv && Math.sin(performance.now() / 70) > 0
  const alpha = (tank.hidden ? 0.1 : 1) * (blink ? 0.4 : 1)
  const spot = project(tank.x, tank.y, 0)
  ctx.save()
  ctx.globalAlpha = alpha

  ctx.fillStyle = 'rgba(48, 26, 8, 0.38)'
  ctx.beginPath()
  ctx.ellipse(spot.x + 3, spot.y + 7, 18, 10, 0, 0, Math.PI * 2)
  ctx.fill()
  if (player && !tank.hidden) {
    ctx.strokeStyle = player.color
    ctx.lineWidth = 2.5
    ctx.beginPath()
    ctx.ellipse(spot.x, spot.y, 21, 21 * CAM.tilt, 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  const bodyA = screenAngle(tank.body || 0)
  const aimA = screenAngle(tank.turret || 0)
  ctx.translate(spot.x, spot.y)

  ctx.save()
  ctx.translate(2, 3.4)
  ctx.rotate(bodyA)
  drawTreads(ctx, false)
  drawHull(ctx, color, false)
  ctx.restore()

  ctx.save()
  ctx.rotate(bodyA)
  drawTreads(ctx, true)
  drawHull(ctx, color, true)
  ctx.restore()

  ctx.save()
  ctx.rotate(aimA)
  ctx.fillStyle = '#1c1815'
  roundRect(ctx, 5, -2.5, 22, 5, 2)
  ctx.fill()
  ctx.fillStyle = rocket ? '#e07a32' : '#3a342e'
  roundRect(ctx, 5, -3.1, 22, 3.6, 2)
  ctx.fill()
  ctx.fillStyle = rocket ? '#ffd0a0' : '#6e665c'
  ctx.beginPath()
  ctx.arc(27, -0.6, rocket ? 3.3 : 2.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = shade(color, -48)
  ctx.beginPath()
  ctx.arc(1.6, 2.6, 8.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = shade(color, 16)
  ctx.beginPath()
  ctx.arc(0, 0, 8.6, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(255,255,255,0.62)'
  ctx.beginPath()
  ctx.arc(-2.6, -2.8, 2.4, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function drawMine(ctx, mine, time) {
  const shadow = project(mine.x, mine.y + 1, 0)
  ctx.fillStyle = 'rgba(50, 28, 10, 0.25)'
  ctx.beginPath()
  ctx.ellipse(shadow.x, shadow.y, 7, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  drawCylinder(ctx, mine.x, mine.y, 6.2, 0, 4.6, '#3a342f', '#5c564e')
  const blink = mine.fuse < 3 ? 14 : 3.5
  const on = Math.sin(time * blink) > 0
  const lamp = project(mine.x, mine.y, 5.2)
  ctx.fillStyle = on ? '#ffd24a' : '#6a5a30'
  ctx.beginPath()
  ctx.arc(lamp.x, lamp.y, 1.8, 0, Math.PI * 2)
  ctx.fill()
}

function drawBullet(ctx, bullet) {
  const len = Math.hypot(bullet.vx, bullet.vy) || 1
  const trail = bullet.rocket ? 18 : 11
  const z = 13
  const tip = project(bullet.x, bullet.y, z)
  const tail = project(bullet.x - (bullet.vx / len) * trail, bullet.y - (bullet.vy / len) * trail, z)
  ctx.strokeStyle = bullet.rocket ? 'rgba(255, 170, 80, 0.8)' : bullet.foe ? 'rgba(255, 196, 140, 0.75)' : 'rgba(255, 248, 220, 0.9)'
  ctx.lineWidth = bullet.rocket ? 2.5 : 1.6
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(tail.x, tail.y)
  ctx.lineTo(tip.x, tip.y)
  ctx.stroke()
  ctx.fillStyle = bullet.rocket ? '#ffb15a' : '#fffdf6'
  ctx.beginPath()
  ctx.arc(tip.x, tip.y, bullet.rocket ? 3.4 : 2.6, 0, Math.PI * 2)
  ctx.fill()
}

function drawCross(ctx, x, y, color) {
  const p = project(x, y, 0.8)
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.strokeStyle = 'rgba(255, 248, 230, 0.85)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.arc(0, 0, 8, 0, Math.PI * 2)
  ctx.moveTo(-15, 0)
  ctx.lineTo(-5, 0)
  ctx.moveTo(5, 0)
  ctx.lineTo(15, 0)
  ctx.moveTo(0, -15)
  ctx.lineTo(0, -5)
  ctx.moveTo(0, 5)
  ctx.lineTo(0, 15)
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.stroke()
  ctx.restore()
}

function drawNames(ctx, state) {
  if ((state.players?.length || 0) < 2) return
  ctx.font = '700 12px Segoe UI, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const tank of state.tanks) {
    if (!tank.alive || tank.team !== 'player' || tank.hidden) continue
    const p = project(tank.x, tank.y, 30)
    const color = PLAYERS[tank.slot]?.color || '#4a3018'
    const width = ctx.measureText(tank.name).width
    ctx.fillStyle = 'rgba(255, 248, 236, 0.92)'
    ctx.beginPath()
    ctx.roundRect(p.x - width / 2 - 7, p.y - 8, width + 14, 16, 8)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillText(tank.name, p.x, p.y + 0.5)
  }
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d')
  const parent = canvas.parentElement
  let frame = layout(16, 12)
  let viewW = frame.viewW
  let viewH = frame.viewH
  let scale = 1
  let dpr = 1
  let tracks = []
  let lastPos = new Map()
  let seenBoom = new Set()
  let particles = []
  let shake = 0
  let fxKey = ''

  function resize() {
    const maxW = Math.max(280, parent.clientWidth - 28)
    const maxH = Math.max(200, parent.clientHeight - 28)
    scale = Math.min(maxW / viewW, maxH / viewH)
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.style.width = `${Math.round(viewW * scale)}px`
    canvas.style.height = `${Math.round(viewH * scale)}px`
    canvas.width = Math.max(1, Math.round(viewW * scale * dpr))
    canvas.height = Math.max(1, Math.round(viewH * scale * dpr))
  }

  function resetFx() {
    tracks = []
    lastPos.clear()
    seenBoom.clear()
    particles = []
    shake = 0
  }

  function worldFromEvent(event) {
    const rect = canvas.getBoundingClientRect()
    const sx = ((event.clientX - rect.left) / rect.width) * viewW
    const sy = ((event.clientY - rect.top) / rect.height) * viewH
    return unproject(sx, sy)
  }

  function updateFx(state, dt) {
    const key = `${state.round}:${state.missionIndex}`
    if (key !== fxKey) {
      fxKey = key
      resetFx()
    }
    shake = Math.max(0, shake - dt * 30)
    for (const tank of state.tanks) {
      if (!tank.alive) {
        lastPos.delete(tank.id)
        continue
      }
      const prev = lastPos.get(tank.id)
      const dx = prev ? tank.x - prev.x : 0
      const dy = prev ? tank.y - prev.y : 0
      const dist = Math.hypot(dx, dy)
      if (!prev || dist >= 42 || tank.hidden) {
        lastPos.set(tank.id, { x: tank.x, y: tank.y })
      } else if (dist > 3.2) {
        const side = tank.body || Math.atan2(dy, dx)
        const ox = Math.cos(side + Math.PI / 2) * 12
        const oy = Math.sin(side + Math.PI / 2) * 12
        tracks.push({ x1: prev.x + ox, y1: prev.y + oy, x2: tank.x + ox, y2: tank.y + oy, age: 0 })
        tracks.push({ x1: prev.x - ox, y1: prev.y - oy, x2: tank.x - ox, y2: tank.y - oy, age: 0 })
        lastPos.set(tank.id, { x: tank.x, y: tank.y })
      }
    }
    for (const boom of state.booms) {
      if (seenBoom.has(boom.id)) continue
      seenBoom.add(boom.id)
      shake = Math.min(11, shake + (boom.r > 50 ? 6 : 3.5))
      for (let i = 0; i < 8; i++) {
        const angle = Math.random() * Math.PI * 2
        const speed = 40 + Math.random() * 110
        particles.push({
          x: boom.x,
          y: boom.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          age: 0,
          life: 0.28 + Math.random() * 0.22,
        })
      }
    }
    for (const particle of particles) {
      particle.age += dt
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
    }
    particles = particles.filter((particle) => particle.age < particle.life)
    for (const track of tracks) track.age += dt
    if (tracks.length > 900) tracks.splice(0, tracks.length - 900)
    tracks = tracks.filter((track) => track.age < 9)
  }

  function draw(state, dt, opts = {}) {
    if (!state) return
    const next = layout(state.cols, state.rows)
    if (next.viewW !== viewW || next.viewH !== viewH) {
      frame = next
      viewW = next.viewW
      viewH = next.viewH
      resize()
    }
    updateFx(state, dt)
    ctx.setTransform(dpr * scale, 0, 0, dpr * scale, 0, 0)
    ctx.clearRect(0, 0, viewW, viewH)
    ctx.save()
    ctx.lineJoin = 'round'
    if (shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake)
    }

    drawFloor(ctx, next.worldW, next.worldH)

    ctx.lineCap = 'round'
    for (const track of tracks) {
      const fade = 1 - track.age / 9
      const a = project(track.x1, track.y1, 0.4)
      const b = project(track.x2, track.y2, 0.4)
      ctx.strokeStyle = `rgba(74, 40, 14, ${0.82 * fade})`
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }

    const tiles = decodeTiles(state.tiles)
    const queue = []
    const t = TILE
    drawFrame(ctx, next.worldW, next.worldH)
    const used = new Uint8Array(state.cols * state.rows)
    for (let r = 0; r < state.rows; r++) {
      for (let c = 0; c < state.cols; c++) {
        const id = tiles[r * state.cols + c]
        if (id !== 1 && id !== 2 || used[r * state.cols + c]) continue
        let w = 1
        while (c + w < state.cols && tiles[r * state.cols + c + w] === id && !used[r * state.cols + c + w]) w += 1
        let h = 1
        while (r + h < state.rows) {
          let same = true
          for (let k = 0; k < w; k++) {
            if (tiles[(r + h) * state.cols + c + k] !== id || used[(r + h) * state.cols + c + k]) same = false
          }
          if (!same) break
          h += 1
        }
        for (let rr = r; rr < r + h; rr++) {
          for (let cc = c; cc < c + w; cc++) used[rr * state.cols + cc] = 1
        }
        const x = c * t
        const y = r * t
        const bw = w * t
        const bh = h * t
        queue.push({ y: y + bh, x, draw: () => drawCrate(ctx, x, y, bw, bh, id) })
      }
    }
    queue.sort((a, b) => a.y - b.y || a.x - b.x)
    for (const item of queue) item.draw()

    const actors = []
    for (const mine of state.mines) {
      actors.push({ y: mine.y, x: mine.x, draw: () => drawMine(ctx, mine, state.time) })
    }
    for (const tank of state.tanks) {
      actors.push({ y: tank.y, x: tank.x, draw: () => drawTank(ctx, tank) })
    }
    for (const bullet of state.bullets) {
      actors.push({ y: bullet.y, x: bullet.x, draw: () => drawBullet(ctx, bullet) })
    }
    actors.sort((a, b) => a.y - b.y || a.x - b.x)
    for (const item of actors) item.draw()

    drawNames(ctx, state)

    for (const particle of particles) {
      const p = project(particle.x, particle.y, 8)
      ctx.globalAlpha = 1 - particle.age / particle.life
      ctx.fillStyle = '#ffb15a'
      ctx.fillRect(p.x, p.y, 3, 3)
      ctx.globalAlpha = 1
    }
    for (const boom of state.booms) {
      const t = Math.min(1, boom.age / boom.life)
      const p = project(boom.x, boom.y, 8)
      ctx.globalAlpha = 1 - t
      ctx.strokeStyle = 'rgba(255, 220, 150, 0.9)'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(p.x, p.y, 6 + t * boom.r * 0.55, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#ff7a32'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 5 + t * boom.r * 0.28, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffe7a8'
      ctx.beginPath()
      ctx.arc(p.x, p.y, 2 + t * 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.globalAlpha = 1
    }
    for (const spark of state.sparks) {
      const p = project(spark.x, spark.y, 6)
      ctx.globalAlpha = 1 - spark.age / spark.life
      ctx.fillStyle = '#fff6d0'
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3)
      ctx.globalAlpha = 1
    }
    ctx.font = '800 22px Segoe UI, Trebuchet MS, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    for (const text of state.texts) {
      if (text.age >= text.life) continue
      const p = project(text.x, text.y, 18)
      const y = p.y - text.age * 28
      ctx.lineWidth = 4
      ctx.strokeStyle = '#fffaf0'
      ctx.strokeText(text.text, p.x, y)
      ctx.fillStyle = text.color
      ctx.fillText(text.text, p.x, y)
    }
    if (opts.crosshair) drawCross(ctx, opts.crosshair.x, opts.crosshair.y, opts.crosshair.color)
    ctx.restore()
  }

  new ResizeObserver(() => resize()).observe(parent)
  resize()
  return { draw, worldFromEvent, resetFx, resize }
}
