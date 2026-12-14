import { TILE } from '../game/constants.js'

// Casillas del mapa. Para añadir una:
// 1. Elige un carácter de un solo símbolo y un id de un dígito (0-9).
// 2. Regístralo en TILE_CHAR.
// 3. Si bloquea el paso, añádelo a SOLID. Si una mina puede romperlo, a BREAKABLE.
// 4. Dibuja ese id en src/render/renderer.js (drawBlock).
export const TILE_CHAR = {
  '.': 0,
  W: 1,
  C: 2,
  '#': 3,
}

const SOLID = new Set([1, 2, 3])
const BREAKABLE = new Set([2])

export function isSolid(id) {
  return SOLID.has(id)
}

export function isBreakable(id) {
  return BREAKABLE.has(id)
}

export function parseMap(rows) {
  if (!rows?.length) throw new Error('Mapa vacío')
  const height = rows.length
  const width = rows[0].length
  const ids = new Array(width * height)
  for (let r = 0; r < height; r++) {
    const row = rows[r]
    if (row.length !== width) {
      throw new Error(`Fila ${r + 1} mide ${row.length} y la primera mide ${width}`)
    }
    for (let c = 0; c < width; c++) {
      const id = TILE_CHAR[row[c]]
      if (id == null) {
        throw new Error(`Casilla "${row[c]}" desconocida en columna ${c + 1}, fila ${r + 1}`)
      }
      ids[r * width + c] = id
    }
  }
  return { width, height, ids }
}

export function decodeTiles(value) {
  if (Array.isArray(value)) return value.slice()
  const out = new Array(value.length)
  for (let i = 0; i < value.length; i++) out[i] = value.charCodeAt(i) - 48
  return out
}

export function tileCenter(c, r) {
  return { x: (c + 0.5) * TILE, y: (r + 0.5) * TILE }
}
