type Point = { x: number; y: number }
type Bounds = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

// Top-left origin in backing pixels. Only WebGL readPixels inverts Y.
export function canvasPixel(clientX: number, clientY: number, bounds: Bounds,
    width: number, height: number, flipped: boolean): Point | undefined {
  if (!bounds.width || !bounds.height) return
  const x = Math.floor((clientX - bounds.left) / bounds.width * width)
  const y = Math.floor((clientY - bounds.top) / bounds.height * height)
  if (!(x >= 0 && x < width && y >= 0 && y < height)) return
  return { x: flipped ? width - 1 - x : x, y }
}

// Screen coordinates stay stable when the window itself moves during a drag.
export function isDragging(press: Point & { moved: boolean }, screenX: number, screenY: number) {
  const dx = screenX - press.x
  const dy = screenY - press.y
  return press.moved || dx * dx + dy * dy >= 9
}

export function nextClick(count: number, lastClick: number, now: number) {
  return now - lastClick < 1500 ? count + 1 : 1
}
