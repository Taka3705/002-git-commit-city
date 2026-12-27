import { FOOTPRINT, RISE, TILE, type Layout } from './layout'

export interface Point { x: number; y: number }
export interface HitArea { path: string; faces: Point[][] }
export interface BuildingVisual { height: number; glow: number; visible: boolean }

export function project(x: number, y: number, height = 0): Point {
  return { x: (x - y) * TILE, y: (x + y) * RISE - height }
}

export function cityCamera(layout: Layout, width: number, height: number) {
  const left = -layout.depth * TILE
  const right = layout.width * TILE
  const top = layout.buildings.length ? -150 : -38
  const bottom = (layout.width + layout.depth) * RISE
  const pad = width < 500 ? 22 : 48
  const scale = Math.max(0.01, Math.min((width - pad * 2) / (right - left || 1), (height - 64) / (bottom - top), 1.65))
  return {
    scale,
    x: (width - (left + right) * scale) / 2,
    y: (height - (top + bottom) * scale) / 2 + 5,
  }
}

export function buildingFaces(x: number, y: number, height: number) {
  const far = project(x, y, height)
  const right = project(x + FOOTPRINT, y, height)
  const front = project(x + FOOTPRINT, y + FOOTPRINT, height)
  const left = project(x, y + FOOTPRINT, height)
  const ground = (point: Point) => ({ x: point.x, y: point.y + height })
  return [
    [left, front, ground(front), ground(left)],
    [front, right, ground(right), ground(front)],
    [far, right, front, left],
  ]
}

function polygon(ctx: CanvasRenderingContext2D, points: Point[], fill: string, stroke?: string) {
  ctx.beginPath()
  ctx.moveTo(points[0].x, points[0].y)
  for (const point of points.slice(1)) ctx.lineTo(point.x, point.y)
  ctx.closePath()
  ctx.fillStyle = fill
  ctx.fill()
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.stroke()
  }
}

function groundRect(x: number, y: number, width: number, depth: number) {
  return [project(x, y), project(x + width, y), project(x + width, y + depth), project(x, y + depth)]
}

export function drawCity(
  ctx: CanvasRenderingContext2D, layout: Layout, width: number, height: number,
  visual: (path: string) => BuildingVisual, selected?: string,
) {
  const camera = cityCamera(layout, width, height)
  const areas: HitArea[] = []
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.translate(camera.x, camera.y)
  ctx.scale(camera.scale, camera.scale)
  ctx.lineWidth = 1 / camera.scale
  if (layout.buildings.length) {
    const { width: cols, depth: rows } = layout
    polygon(ctx, groundRect(-0.65, -0.65, cols + 1.3, rows + 1.3), '#121f2d', '#263d50')
    for (const district of layout.districts) {
      const { x, y, cols, rows, colors } = district
      polygon(ctx, groundRect(x - 0.14, y - 0.14, cols + 0.28, rows + 0.28), colors[2] + '50', colors[1] + '80')
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          polygon(ctx, groundRect(x + col + 0.035, y + row + 0.035, 0.93, 0.93), '#0e1c2b75', '#91afcc19')
        }
      }
    }
  }
  for (const building of layout.buildings) {
    const value = visual(building.path)
    if (!value.visible) continue
    const faces = buildingFaces(building.x, building.y, value.height)
    const [roof, left, right] = building.colors
    const edge = selected === building.path ? '#ffffff' : '#101c2bb3'
    polygon(ctx, faces[0], left, edge)
    polygon(ctx, faces[1], right, edge)
    polygon(ctx, faces[2], roof, edge)
    if (value.glow > 0) polygon(ctx, faces[2], 'rgba(255, 255, 255, ' + value.glow * 0.68 + ')')
    areas.push({
      path: building.path,
      faces: faces.map(face => face.map(point => ({
        x: point.x * camera.scale + camera.x,
        y: point.y * camera.scale + camera.y,
      }))),
    })
  }
  ctx.restore()
  return areas
}

function contains(face: Point[], point: Point) {
  let positive = false
  let negative = false
  for (let index = 0; index < face.length; index++) {
    const a = face[index]
    const b = face[(index + 1) % face.length]
    const side = (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x)
    if (side > 0) positive = true
    if (side < 0) negative = true
    if (positive && negative) return false
  }
  return positive || negative
}

export function hitTest(areas: readonly HitArea[], point: Point) {
  for (let index = areas.length - 1; index >= 0; index--) {
    if (areas[index].faces.some(face => contains(face, point))) return areas[index].path
  }
}
