export function createControls(canvas, toWorld) {
  const down = new Set()
  let mx = 0
  let my = 0
  let inside = false
  let shooting = false
  let mineEdge = false
  let muteEdge = false
  let lastAim = -Math.PI / 2

  window.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) {
      event.preventDefault()
    }
    down.add(event.code)
    if (event.repeat) return
    if (event.code === 'KeyF' || event.code === 'KeyQ') mineEdge = true
    if (event.code === 'KeyM') muteEdge = true
  })
  window.addEventListener('keyup', (event) => down.delete(event.code))

  canvas.addEventListener('pointermove', (event) => {
    const point = toWorld(event)
    mx = point.x
    my = point.y
    inside = true
  })
  canvas.addEventListener('pointerleave', () => {
    inside = false
  })
  canvas.addEventListener('pointerdown', (event) => {
    const point = toWorld(event)
    mx = point.x
    my = point.y
    inside = true
    if (event.button === 0) shooting = true
    if (event.button === 2) {
      mineEdge = true
      event.preventDefault()
    }
  })
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) shooting = false
  })
  canvas.addEventListener('contextmenu', (event) => event.preventDefault())

  return {
    read(origin) {
      let ax = 0
      let ay = 0
      if (down.has('KeyA') || down.has('ArrowLeft')) ax -= 1
      if (down.has('KeyD') || down.has('ArrowRight')) ax += 1
      if (down.has('KeyW') || down.has('ArrowUp')) ay -= 1
      if (down.has('KeyS') || down.has('ArrowDown')) ay += 1
      let aim = lastAim
      if (origin && inside) {
        aim = Math.atan2(my - origin.y, mx - origin.x)
        lastAim = aim
      }
      const mine = mineEdge
      const mute = muteEdge
      mineEdge = false
      muteEdge = false
      return {
        ax,
        ay,
        aim,
        shoot: shooting || down.has('Space'),
        mine,
        mute,
        pointer: { x: mx, y: my, inside },
      }
    },
  }
}
