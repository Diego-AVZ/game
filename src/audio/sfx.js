export function createSfx() {
  let ctx = null
  let muted = false
  let lastBounce = 0

  function ac() {
    if (!ctx) ctx = new AudioContext()
    if (ctx.state === 'suspended') ctx.resume()
    return ctx
  }

  function tone(freq, dur, type, gain, slide = 0) {
    if (muted) return
    const audio = ac()
    const osc = audio.createOscillator()
    const amp = audio.createGain()
    osc.type = type
    osc.frequency.value = freq
    if (slide) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur)
    }
    amp.gain.value = gain
    amp.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + dur)
    osc.connect(amp)
    amp.connect(audio.destination)
    osc.start()
    osc.stop(audio.currentTime + dur + 0.02)
  }

  function noise(dur, gain) {
    if (muted) return
    const audio = ac()
    const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * dur), audio.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length)
    const source = audio.createBufferSource()
    source.buffer = buffer
    const amp = audio.createGain()
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 420
    amp.gain.value = gain
    source.connect(filter)
    filter.connect(amp)
    amp.connect(audio.destination)
    source.start()
  }

  return {
    unlock() {
      try { ac() } catch { /* el navegador aún no deja sonar */ }
    },
    toggle() {
      muted = !muted
      return muted
    },
    get muted() {
      return muted
    },
    play(events) {
      if (!events?.length || muted) return
      let boomed = false
      for (const event of events) {
        if (event.k === 'shoot') tone(540, 0.06, 'square', 0.035)
        else if (event.k === 'rocket') tone(300, 0.1, 'sawtooth', 0.04, -140)
        else if (event.k === 'mine') tone(210, 0.07, 'triangle', 0.04)
        else if (event.k === 'hit') tone(170, 0.18, 'triangle', 0.05, -90)
        else if (event.k === 'boom' || event.k === 'die') {
          if (!boomed) {
            noise(0.16, 0.07)
            boomed = true
          }
        } else if (event.k === 'bounce') {
          const now = performance.now()
          if (now - lastBounce > 45) {
            lastBounce = now
            tone(920, 0.035, 'square', 0.025)
          }
        } else if (event.k === 'clear') {
          tone(523, 0.1, 'square', 0.045)
          setTimeout(() => tone(659, 0.1, 'square', 0.045), 110)
          setTimeout(() => tone(784, 0.16, 'square', 0.045), 220)
        } else if (event.k === 'fail') tone(196, 0.28, 'sawtooth', 0.05, -90)
      }
    },
  }
}
