export function wrap(angle) {
  let a = angle
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

export function steer(current, target, maxDelta) {
  const delta = wrap(target - current)
  if (Math.abs(delta) <= maxDelta) return wrap(current + delta)
  return wrap(current + Math.sign(delta) * maxDelta)
}

export function lerpAngle(a, b, t) {
  return wrap(a + wrap(b - a) * t)
}
