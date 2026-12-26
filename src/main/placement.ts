import type { Rectangle } from 'electron'

export function walkDistance(area: Rectangle, pet: Rectangle, homeX: number, size: number, random = Math.random, range = 120) {
  const radius = Math.round(range * size)
  const left = Math.max(area.x, homeX - radius) - pet.x
  const right = Math.min(area.x + area.width - pet.width, homeX + radius) - pet.x
  const minimum = 16 * size
  const choices = [left, right].filter((d, i) => i ? d >= minimum : d <= -minimum)
  if (!choices.length) return 0
  const bound = choices[Math.floor(random() * choices.length)]
  const length = Math.min(Math.abs(bound), (32 + random() * 45) * size)
  return Math.sign(bound) * Math.floor(length)
}

export const initialPanelHeight = 500

// Place the settings surface above the sprite, then beside it, then below.
// On tiny screens reduce its scrollable height to the larger free region.
export function panelBounds(area: Rectangle, pet: Rectangle, size: number, requestedHeight = initialPanelHeight): Rectangle {
  const width = Math.min(292, area.width)
  let height = Math.min(requestedHeight, area.height)
  const center = pet.x + pet.width / 2
  const half = Math.min(pet.width / 2, 150 * size)
  const bottom = pet.y + pet.height
  const top = Math.max(pet.y, bottom - 56 - Math.ceil(253 * size))
  const right = area.x + area.width
  const end = area.y + area.height
  const x = Math.max(area.x, Math.min(right - width, Math.round(center - width / 2)))
  const y = Math.max(area.y, Math.min(end - height, bottom - height))
  if (top - area.y >= height) return { x, y: top - height, width, height }
  const edge = Math.round(center + half + 4)
  if (edge + width <= right) return { x: edge, y, width, height }
  const start = Math.round(center - half - 4 - width)
  if (start >= area.x) return { x: start, y, width, height }
  if (end - bottom >= height) return { x, y: bottom, width, height }
  const above = top - area.y >= end - bottom
  height = Math.min(height, Math.max(120, above ? top - area.y : end - bottom))
  return { x, y: above ? Math.max(area.y, top - height) : Math.min(end - height, bottom), width, height }
}
