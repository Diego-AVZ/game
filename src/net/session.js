import { joinRoom } from 'trystero'

// La partida no necesita servidor propio.
// En el mismo navegador se usa un canal local; a distancia, WebRTC
// con la red pública de señalización de Trystero (hay que tener internet).

export function createSession() {
  const selfId = crypto.randomUUID().replace(/-/g, '').slice(0, 10)
  const known = new Map()
  const lastSeq = new Map()
  const handlers = {}
  let bc = null
  let room = null
  let action = null
  let roomCode = ''
  let myName = 'Jugador'
  let stopped = true
  let outSeq = 0
  let generation = 0
  let hbTimer = 0
  let watchTimer = 0

  function emit(type, payload) {
    handlers[type]?.(payload)
  }

  function ingest(packet, rtcPeerId) {
    if (stopped || !packet || packet.v !== 1 || packet.room !== roomCode) return
    if (packet.from === selfId) return
    const prev = lastSeq.get(packet.from) || 0
    if (packet.seq && packet.seq <= prev) return
    if (packet.seq) lastSeq.set(packet.from, packet.seq)

    if (packet.t === 'bye') {
      if (known.delete(packet.from)) emit('unlink', { id: packet.from })
      return
    }

    let info = known.get(packet.from)
    const isNew = !info
    if (!info) {
      info = { name: packet.name || 'Jugador', rtc: null, heard: 0, sawBc: false }
      known.set(packet.from, info)
    }
    info.heard = performance.now()
    if (packet.name) info.name = packet.name
    if (rtcPeerId) info.rtc = rtcPeerId
    else info.sawBc = true
    if (isNew) emit('link', { id: packet.from, name: info.name })
    if (packet.t && packet.t !== 'hb') emit('msg', { id: packet.from, packet })
  }

  function dropRtc(peerId) {
    for (const [id, info] of known) {
      if (info.rtc !== peerId) continue
      info.rtc = null
      if (!info.sawBc || performance.now() - info.heard > 3500) {
        known.delete(id)
        emit('unlink', { id })
      }
    }
  }

  function sweep() {
    const now = performance.now()
    for (const [id, info] of known) {
      const stale = now - info.heard
      if (stale > 8000 || (!info.rtc && stale > 3500)) {
        known.delete(id)
        emit('unlink', { id })
      }
    }
  }

  function send(msg) {
    if (stopped || !roomCode) return
    const packet = {
      v: 1,
      room: roomCode,
      from: selfId,
      name: myName,
      seq: ++outSeq,
      ...msg,
    }
    try { bc?.postMessage(packet) } catch { /* el canal ya se cerró */ }
    if (action) {
      const pending = action.send(packet)
      if (pending?.catch) pending.catch(() => {})
    }
  }

  async function connectRtc(gen) {
    let next = null
    try {
      next = joinRoom({
        appId: 'diego-tanques-arena',
        maxUsers: 6,
        relayConfig: { warnOnRelayFailure: false },
      }, `tanques-${roomCode}`)
      await Promise.race([
        next.ready,
        new Promise((resolve) => setTimeout(resolve, 5000)),
      ])
      if (stopped || gen !== generation) {
        next.leave().catch(() => {})
        return
      }
      room = next
      action = room.makeAction('g')
      action.onMessage((data, ctx) => ingest(data, ctx?.peerId || null))
      room.onPeerLeave((ctx) => dropRtc(ctx.peerId))
      room.onError((error) => {
        if (error?.code && error.code !== 'relay-failed') console.warn('Sala:', error.code)
      })
      emit('rtc', { up: true })
    } catch (error) {
      console.warn(error)
      if (next && next !== room) next.leave?.().catch(() => {})
    }
  }

  async function open({ code, name }) {
    leave()
    const gen = generation
    stopped = false
    roomCode = code
    myName = name
    known.clear()
    lastSeq.clear()
    outSeq = 0
    bc = new BroadcastChannel(`tanques-${roomCode}`)
    bc.onmessage = (event) => ingest(event.data, null)
    hbTimer = window.setInterval(() => send({ t: 'hb' }), 1000)
    watchTimer = window.setInterval(sweep, 500)
    send({ t: 'hb' })
    connectRtc(gen)
  }

  function leave() {
    if (!stopped) send({ t: 'bye' })
    generation += 1
    stopped = true
    clearInterval(hbTimer)
    clearInterval(watchTimer)
    try { bc?.close() } catch { /* ya cerrado */ }
    bc = null
    action = null
    const closing = room
    room = null
    roomCode = ''
    if (closing) closing.leave().catch(() => {})
  }

  return {
    id: selfId,
    open,
    send,
    leave,
    on(type, fn) {
      handlers[type] = fn
    },
  }
}
