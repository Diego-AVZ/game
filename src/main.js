import { MAX_PLAYERS, PLAYERS, START_LIVES, TANK_R } from './game/constants.js'
import { PLAYER } from './tanks/catalog.js'
import { lerpAngle } from './game/math.js'
import { addPlayer, applyCarry, createMatch, drainEvents, removePlayer, tick } from './game/simulation.js'
import { capture } from './game/view.js'
import { moveBody } from './world/collision.js'
import { decodeTiles } from './world/tiles.js'
import { getMission, missionCount, validateMissions } from './levels/index.js'
import { createRenderer } from './render/renderer.js'
import { createControls } from './input/controls.js'
import { createSfx } from './audio/sfx.js'
import { createSession } from './net/session.js'

const $ = (id) => document.getElementById(id)
const canvas = $('view')
const sfx = createSfx()
const session = createSession()
const renderer = createRenderer(canvas)
const controls = createControls(canvas, renderer.worldFromEvent)

const ui = {
  menu: $('menu'),
  lobby: $('lobby'),
  hud: $('hud'),
  banner: $('banner'),
  end: $('endcard'),
  tip: $('tip'),
  notice: $('notice'),
  status: $('net-status'),
  code: $('room-code'),
  players: $('lobby-players'),
  mission: $('lobby-mission'),
  detail: $('lobby-detail'),
  guest: $('guest-wait'),
  scores: $('scores'),
  missionName: $('mission-name'),
  left: $('enemy-left'),
  bannerTitle: $('banner-title'),
  bannerSub: $('banner-sub'),
  bannerTip: $('banner-tip'),
  endTitle: $('end-title'),
  endSub: $('end-sub'),
  endBtn: $('end-btn'),
  mute: $('btn-mute'),
}

let screen = 'menu'
let role = null
let myName = 'Jugador'
let roomCode = ''
let hostId = null
let players = []
let missionIndex = 0
let roundId = 0
let sim = null
let latest = null
let snapAt = 0
let lastSnapSeq = 0
let seenRound = -1
let seenMission = -1
let predMap = null
let lastSend = 0
let snapSeq = 0
let mineSeq = 0
let pendingMine = false
let hudKey = ''
let joinTimer = 0
const remoteInputs = new Map()
const mineSeen = new Map()
const shown = new Map()
const predictor = {
  x: 0, y: 0, body: -Math.PI / 2, turret: -Math.PI / 2,
  vx: 0, vy: 0, radius: TANK_R, alive: false, ready: false,
}

const preview = createMatch(
  getMission(0),
  [{ id: 'preview', name: '', slot: 0 }],
  0,
  missionCount(),
  0,
)
preview.phase = 'play'

function cleanName(value) {
  const name = (value || '').replace(/\s+/g, ' ').trim().slice(0, 14)
  return name || 'Jugador'
}

function normalizeCode(value) {
  return (value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5)
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  for (let i = 0; i < 5; i++) code += alphabet[Math.floor(Math.random() * alphabet.length)]
  return code
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]))
}

function freeSlot() {
  const used = new Set(players.map((player) => player.slot))
  for (let i = 0; i < MAX_PLAYERS; i++) if (!used.has(i)) return i
  return -1
}

function setScreen(next) {
  screen = next
  ui.menu.hidden = next !== 'menu'
  ui.lobby.hidden = next !== 'lobby'
  ui.hud.hidden = next !== 'play'
  document.body.classList.toggle('playing', next === 'play')
  if (next !== 'play') {
    ui.banner.hidden = true
    ui.end.hidden = true
    ui.tip.hidden = true
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  requestAnimationFrame(() => renderer.resize())
}

function setStatus(text) {
  ui.status.textContent = text
}

function showNotice(text) {
  ui.notice.textContent = text || ''
}

function lobbyPacket() {
  return {
    t: 'lobby',
    hostId: session.id,
    missionIndex,
    started: screen === 'play',
    players: players.map((player) => ({ id: player.id, name: player.name, slot: player.slot })),
  }
}

function refreshLobby() {
  ui.code.textContent = roomCode
  const level = getMission(missionIndex)
  ui.mission.textContent = `Misión ${missionIndex + 1}`
  const total = level.enemies.length
  ui.detail.textContent = `${level.name} · ${total} ${total === 1 ? 'enemigo' : 'enemigos'}`
  ui.players.innerHTML = players.map((player) => {
    const style = PLAYERS[player.slot]
    return `<li><i style="background:${style.color}"></i>${escapeHtml(player.name)}<span>${style.label}</span></li>`
  }).join('')
  const hosting = role === 'host'
  for (const node of document.querySelectorAll('.host-only')) node.hidden = !hosting
  ui.guest.hidden = hosting
}

function resetView() {
  latest = null
  lastSnapSeq = 0
  seenRound = -1
  seenMission = -1
  predictor.ready = false
  predictor.alive = false
  shown.clear()
  hudKey = ''
}

function startMission(index, carry) {
  missionIndex = index
  sim = createMatch(getMission(index), players, index, missionCount(), ++roundId)
  if (carry) applyCarry(sim, carry.scores, carry.lives)
  predictor.ready = false
  predictor.alive = false
  shown.clear()
  hudKey = ''
  renderer.resetFx()
}

function carriedFrom(current, refill) {
  const scores = { ...current.scores }
  const lives = {}
  if (refill) {
    for (const tank of current.tanks) {
      if (tank.team !== 'player') continue
      let livesLeft = Math.max(tank.lives, 1)
      if (livesLeft < START_LIVES) livesLeft += 1
      lives[tank.ownerId] = Math.min(5, livesLeft)
    }
  }
  return { scores, lives: refill ? lives : null }
}

function maybeAdvance() {
  if (!sim || role === 'client' || sim.handed) return
  if (sim.phase === 'clear' && sim.phaseTime <= 0) {
    sim.handed = true
    const carry = carriedFrom(sim, true)
    startMission(missionIndex + 1, carry)
  } else if (sim.phase === 'fail' && sim.phaseTime <= 0) {
    sim.handed = true
    startMission(missionIndex, carriedFrom(sim, false))
  }
}

function ownOrigin() {
  if (role === 'client') {
    if (predictor.alive) return predictor
    return latest?.tanks.find((tank) => tank.owner === session.id && tank.alive) || null
  }
  return sim?.tanks.find((tank) => tank.ownerId === session.id && tank.alive) || null
}

function updateHud(view) {
  ui.missionName.textContent = view.missionName
  ui.left.textContent = String(view.left)
  const key = view.players.map((player) => `${player.id}:${player.slot}`).join('|')
  if (key !== hudKey) {
    hudKey = key
    ui.scores.replaceChildren()
    for (const player of view.players) {
      const card = document.createElement('div')
      card.className = 'score'
      card.dataset.id = player.id
      card.style.setProperty('--c', (PLAYERS[player.slot] || PLAYERS[0]).color)
      card.innerHTML = `<span class="tag">${PLAYERS[player.slot].label}</span><b class="pts"></b><span class="hearts"></span><small class="pname"></small>`
      ui.scores.appendChild(card)
    }
  }
  for (const player of view.players) {
    const card = ui.scores.querySelector(`[data-id="${CSS.escape(player.id)}"]`)
    if (!card) continue
    card.querySelector('.pts').textContent = String(player.score)
    card.querySelector('.hearts').textContent = player.lives > 0 ? '♥'.repeat(player.lives) : '×'
    card.querySelector('.pname').textContent = player.name
  }
  const showTip = view.tip && (view.phase === 'intro' || view.time < 9)
  ui.tip.hidden = !showTip
  if (showTip) ui.tip.textContent = view.tip

  ui.banner.hidden = view.phase !== 'intro'
  if (view.phase === 'intro') {
    ui.bannerTitle.textContent = view.missionName
    ui.bannerSub.textContent = `Tanques enemigos: ${view.total}`
    ui.bannerTip.textContent = view.levelName
  }

  if (view.phase === 'clear' || view.phase === 'fail' || view.phase === 'win') {
    ui.end.hidden = false
    if (view.phase === 'clear') {
      ui.endTitle.textContent = 'Misión superada'
      ui.endSub.textContent = 'Preparando la siguiente…'
      ui.endBtn.hidden = true
    } else if (view.phase === 'fail') {
      ui.endTitle.textContent = '¡Tocado!'
      ui.endSub.textContent = 'Otra oportunidad…'
      ui.endBtn.hidden = true
    } else {
      ui.endTitle.textContent = 'Patio despejado'
      ui.endSub.textContent = role === 'client'
        ? 'El anfitrión puede empezar otra vez.'
        : 'Habéis terminado las 12 misiones.'
      ui.endBtn.hidden = role === 'client'
    }
  } else {
    ui.end.hidden = true
  }
}

function crosshair(input, origin) {
  if (screen !== 'play' || !input.pointer.inside || !origin) return null
  const slot = players.find((player) => player.id === session.id)?.slot ?? 0
  return { x: input.pointer.x, y: input.pointer.y, color: PLAYERS[slot].cross }
}

function smoothTanks(snap, dt) {
  const ids = new Set()
  const out = []
  const k = Math.min(1, dt * 16)
  for (const tank of snap.tanks) {
    ids.add(tank.id)
    if (tank.owner === session.id && predictor.alive) {
      out.push({
        ...tank,
        x: predictor.x,
        y: predictor.y,
        body: predictor.body,
        turret: predictor.turret,
        alive: 1,
      })
      continue
    }
    let sample = shown.get(tank.id)
    if (!sample) {
      sample = { ...tank }
      shown.set(tank.id, sample)
    } else if (Math.hypot(tank.x - sample.x, tank.y - sample.y) > 110) {
      Object.assign(sample, tank)
    } else {
      sample.x += (tank.x - sample.x) * k
      sample.y += (tank.y - sample.y) * k
      sample.body = lerpAngle(sample.body, tank.body, k)
      sample.turret = lerpAngle(sample.turret, tank.turret, k)
      sample.alive = tank.alive
      sample.hidden = tank.hidden
      sample.inv = tank.inv
      sample.kind = tank.kind
      sample.team = tank.team
      sample.slot = tank.slot
      sample.name = tank.name
    }
    out.push(sample)
  }
  for (const id of shown.keys()) if (!ids.has(id)) shown.delete(id)
  return out
}

function clientView(dt) {
  const extra = Math.min(0.09, (performance.now() - snapAt) / 1000)
  return {
    ...latest,
    tanks: smoothTanks(latest, dt),
    bullets: latest.bullets.map((bullet) => ({
      ...bullet,
      x: bullet.x + bullet.vx * extra,
      y: bullet.y + bullet.vy * extra,
    })),
    booms: latest.booms.map((boom) => ({ ...boom, age: boom.age + extra })),
    sparks: latest.sparks.map((spark) => ({ ...spark, age: spark.age + extra })),
    texts: latest.texts.map((text) => ({ ...text, age: text.age + extra })),
  }
}

function onSnap(snap) {
  if (snap.seq != null && snap.seq <= lastSnapSeq) return
  if (snap.seq != null) lastSnapSeq = snap.seq
  if (snap.round !== seenRound || snap.missionIndex !== seenMission) {
    seenRound = snap.round
    seenMission = snap.missionIndex
    predictor.ready = false
    predictor.alive = false
    shown.clear()
    hudKey = ''
    renderer.resetFx()
  }
  latest = snap
  snapAt = performance.now()
  predMap = { tiles: decodeTiles(snap.tiles), cols: snap.cols, rows: snap.rows }
  sfx.play(snap.events)
  if (screen !== 'play') setScreen('play')
  const me = snap.tanks.find((tank) => tank.owner === session.id)
  if (!me?.alive || snap.phase !== 'play') {
    if (me) {
      predictor.x = me.x
      predictor.y = me.y
      predictor.body = me.body
      predictor.turret = me.turret
    }
    predictor.alive = !!me?.alive && snap.phase === 'play'
    predictor.ready = predictor.alive
    return
  }
  if (!predictor.ready) {
    predictor.x = me.x
    predictor.y = me.y
    predictor.body = me.body
    predictor.turret = me.turret
    predictor.ready = true
  } else {
    const dx = me.x - predictor.x
    const dy = me.y - predictor.y
    if (dx * dx + dy * dy > 80 * 80) {
      predictor.x = me.x
      predictor.y = me.y
    } else {
      predictor.x += dx * 0.35
      predictor.y += dy * 0.35
    }
  }
  predictor.alive = true
  predictor.radius = TANK_R
}

function enterPlay() {
  if (screen === 'play') return
  setScreen('play')
}

function kicked(message) {
  clearTimeout(joinTimer)
  session.leave()
  resetView()
  role = null
  sim = null
  hostId = null
  players = []
  setScreen('menu')
  showNotice(message)
}

function addPeer(id, name) {
  if (role !== 'host' || players.some((player) => player.id === id)) return
  if (players.length >= MAX_PLAYERS) {
    session.send({ t: 'reject', to: id, reason: 'full' })
    return
  }
  const player = { id, name: cleanName(name), slot: freeSlot() }
  players.push(player)
  if (sim && screen === 'play') addPlayer(sim, player)
  refreshLobby()
  session.send(lobbyPacket())
  if (screen === 'play') session.send({ t: 'start', missionIndex })
}

function dropPeer(id) {
  if (role === 'host') {
    const had = players.some((player) => player.id === id)
    players = players.filter((player) => player.id !== id)
    remoteInputs.delete(id)
    mineSeen.delete(id)
    if (sim) removePlayer(sim, id)
    if (had) {
      refreshLobby()
      session.send(lobbyPacket())
    }
    return
  }
  if (id === hostId) kicked('El anfitrión ha cerrado la partida.')
}

function localInputs(input, now) {
  const inputs = new Map()
  inputs.set(session.id, input)
  for (const [id, packed] of remoteInputs) {
    if (!packed) continue
    const seen = mineSeen.get(id) || 0
    const mine = packed.mineSeq > seen
    if (mine) mineSeen.set(id, packed.mineSeq)
    const stale = !packed.at || now - packed.at > 500
    inputs.set(id, {
      ax: stale ? 0 : packed.ax || 0,
      ay: stale ? 0 : packed.ay || 0,
      aim: packed.aim,
      shoot: stale ? false : !!packed.shoot,
      mine: stale ? false : mine,
    })
  }
  return inputs
}

function sendInput(input, now) {
  if (input.mine) pendingMine = true
  if (now - lastSend < 50 && !pendingMine) return
  lastSend = now
  if (pendingMine) {
    mineSeq += 1
    pendingMine = false
  }
  session.send({
    t: 'input',
    input: {
      ax: input.ax,
      ay: input.ay,
      aim: Math.round(input.aim * 1000) / 1000,
      shoot: input.shoot ? 1 : 0,
      mineSeq,
    },
  })
}

function flushHost(now) {
  if (role === 'solo') {
    sfx.play(drainEvents(sim))
    return
  }
  if (role === 'host' && now - lastSend >= 50) {
    lastSend = now
    const events = drainEvents(sim)
    const snap = capture(sim)
    snap.events = events
    snap.seq = ++snapSeq
    session.send({ t: 'snap', snap })
    sfx.play(events)
  }
}

async function startSolo() {
  sfx.unlock()
  clearTimeout(joinTimer)
  session.leave()
  resetView()
  role = 'solo'
  myName = cleanName($('player-name').value)
  hostId = null
  players = [{ id: session.id, name: myName, slot: 0 }]
  showNotice('')
  startMission(0, null)
  setScreen('play')
}

async function startHost(forcedCode) {
  sfx.unlock()
  clearTimeout(joinTimer)
  resetView()
  snapSeq = 0
  role = 'host'
  myName = cleanName($('player-name').value)
  const requested = normalizeCode(forcedCode)
  roomCode = requested.length >= 4 ? requested : makeCode()
  hostId = session.id
  players = [{ id: session.id, name: myName, slot: 0 }]
  missionIndex = 0
  sim = null
  showNotice('')
  setScreen('lobby')
  refreshLobby()
  setStatus('Abriendo la sala…')
  await session.open({ code: roomCode, name: myName })
  setStatus('Comparte el código. Desde este PC puedes entrar con otra pestaña.')
  session.send(lobbyPacket())
}

async function startJoin(code) {
  const next = normalizeCode(code)
  if (next.length < 4) {
    showNotice('Escribe el código de la sala.')
    return
  }
  sfx.unlock()
  resetView()
  role = 'client'
  myName = cleanName($('player-name').value)
  roomCode = next
  hostId = null
  players = []
  sim = null
  showNotice('')
  setScreen('lobby')
  refreshLobby()
  setStatus('Buscando la sala…')
  await session.open({ code: roomCode, name: myName })
  session.send({ t: 'hello', name: myName })
  setStatus('En la sala. Si no aparece, revisa que el anfitrión tenga la pestaña abierta.')
  clearTimeout(joinTimer)
  joinTimer = window.setTimeout(() => {
    if (role === 'client' && screen === 'lobby' && !hostId) {
      setStatus('No encuentro al anfitrión. Comprobad el código y la conexión.')
    }
  }, 8000)
}

function beginMatch() {
  if (role === 'client') return
  startMission(missionIndex, null)
  setScreen('play')
  if (role === 'host') {
    session.send({ t: 'start', missionIndex })
    session.send(lobbyPacket())
  }
}

function replay() {
  if (role === 'client') return
  startMission(0, null)
}

function leaveMatch() {
  clearTimeout(joinTimer)
  session.leave()
  resetView()
  role = null
  sim = null
  hostId = null
  setScreen('menu')
}

session.on('link', ({ id, name }) => {
  if (role === 'host') addPeer(id, name)
  else if (role === 'client') session.send({ t: 'hello', name: myName })
})

session.on('unlink', ({ id }) => dropPeer(id))

session.on('rtc', () => {
  if (screen === 'lobby' && role === 'host') {
    setStatus('Conexión a distancia lista. Pásale el código a tu hermano.')
  }
})

session.on('msg', ({ id, packet }) => {
  if (packet.t === 'reject' && packet.to === session.id) {
    kicked(packet.reason === 'full' ? 'La partida está llena (máximo 3).' : 'No se pudo entrar.')
    return
  }
  if (packet.t === 'hello' && role === 'host') addPeer(id, packet.name)
  if (packet.t === 'lobby' && role === 'client') {
    hostId = packet.hostId
    players = packet.players
    missionIndex = packet.missionIndex
    clearTimeout(joinTimer)
    refreshLobby()
    setStatus(`${players.length} de ${MAX_PLAYERS} jugadores.`)
    if (packet.started) enterPlay()
  }
  if (packet.t === 'start' && role === 'client') {
    hostId = hostId || id
    missionIndex = packet.missionIndex
    enterPlay()
  }
  if (packet.t === 'input' && role === 'host') {
    remoteInputs.set(id, { ...packet.input, at: performance.now() })
  }
  if (packet.t === 'snap' && role === 'client') {
    if (!hostId) hostId = id
    if (id !== hostId) return
    onSnap(packet.snap)
  }
})

$('btn-solo').addEventListener('click', () => startSolo())
$('btn-host').addEventListener('click', () => startHost())
$('join-form').addEventListener('submit', (event) => {
  event.preventDefault()
  startJoin($('join-code').value)
})
$('btn-copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(roomCode)
    $('btn-copy').textContent = 'Copiado'
  } catch {
    $('btn-copy').textContent = roomCode
  }
})
$('btn-prev').addEventListener('click', () => {
  missionIndex = (missionIndex + missionCount() - 1) % missionCount()
  refreshLobby()
  session.send(lobbyPacket())
})
$('btn-next').addEventListener('click', () => {
  missionIndex = (missionIndex + 1) % missionCount()
  refreshLobby()
  session.send(lobbyPacket())
})
$('btn-start').addEventListener('click', () => beginMatch())
$('btn-leave-lobby').addEventListener('click', () => leaveMatch())
$('btn-leave').addEventListener('click', () => leaveMatch())
$('end-btn').addEventListener('click', () => replay())
ui.mute.addEventListener('click', () => {
  sfx.unlock()
  const muted = sfx.toggle()
  ui.mute.textContent = muted ? 'Silencio' : 'Sonido'
})

let last = performance.now()
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  if (screen !== 'play') {
    for (const tank of preview.tanks) tank.turret += dt * 0.45
    renderer.draw(capture(preview), dt)
    requestAnimationFrame(frame)
    return
  }

  const input = controls.read(ownOrigin())
  if (input.mute) {
    const muted = sfx.toggle()
    ui.mute.textContent = muted ? 'Silencio' : 'Sonido'
  }

  if (role === 'client') {
    if (latest?.phase === 'play' && predictor.alive && predMap) {
      predictor.turret = input.aim
      moveBody(predictor, input.ax, input.ay, PLAYER.speed, dt, predMap)
    }
    sendInput(input, now)
    if (latest) {
      const view = clientView(dt)
      renderer.draw(view, dt, { crosshair: crosshair(input, ownOrigin()) })
      updateHud(view)
    } else {
      renderer.draw(capture(preview), dt)
    }
  } else if (sim) {
    const paused = document.hidden && role === 'solo'
    if (!paused) tick(sim, dt, localInputs(input, now))
    const view = capture(sim)
    renderer.draw(view, dt, { crosshair: crosshair(input, ownOrigin()) })
    updateHud(view)
    flushHost(now)
    maybeAdvance()
  }
  requestAnimationFrame(frame)
}

function boot() {
  validateMissions()
  const params = new URLSearchParams(location.search)
  if (params.get('name')) $('player-name').value = params.get('name')
  $('player-name').focus()
  requestAnimationFrame(frame)
  if (params.has('solo')) startSolo()
  else if (params.has('host')) startHost(params.get('host'))
  else if (params.get('join')) startJoin(params.get('join'))
}

if (import.meta.env.DEV) {
  window.__TANQUES = {
    get sim() { return sim },
    get screen() { return screen },
    get role() { return role },
    get players() { return players },
    get latest() { return latest },
  }
}

boot()
