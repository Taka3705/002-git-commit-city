import type { FileStats } from './history'

export const BUILDING_LIMIT = 200
export const TILE = 28
export const RISE = 15
export const FOOTPRINT = 0.73

const palette = [
  ['#67dbed', '#378baf', '#235574'],
  ['#86a7ff', '#526bc8', '#323f87'],
  ['#ef9fae', '#ad647e', '#753e60'],
  ['#a6b4f4', '#6879bf', '#424f86'],
  ['#94dfbd', '#4e9e83', '#306953'],
  ['#f2c082', '#ad7848', '#754e36'],
  ['#d9abef', '#956ab8', '#5d4386'],
  ['#bcd898', '#728f54', '#4c6537'],
  ['#7ddde0', '#40949a', '#27626e'],
  ['#f6d695', '#b69050', '#795d37'],
  ['#b4d58c', '#718f53', '#465a38'],
  ['#efaacc', '#a46092', '#663f61'],
  ['#b0cef5', '#648eb7', '#45658d'],
] as const

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0
const districtOf = (path: string) => path.includes('/') ? path.slice(0, path.indexOf('/')) : ''

export interface Building {
  path: string
  x: number
  y: number
  colors: (typeof palette)[number]
}

export interface District {
  id: string
  x: number
  y: number
  cols: number
  rows: number
  paths: number
  colors: Building['colors']
}

export function createLayout(files: ReadonlyMap<string, FileStats>) {
  const ranked = [...files.values()].sort((a, b) => b.commits - a.commits || compare(a.path, b.path))
  const top = ranked.slice(0, BUILDING_LIMIT)
  const groups = new Map<string, FileStats[]>()
  for (const file of top) {
    const id = districtOf(file.path)
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id)!.push(file)
  }

  const blocks = [...groups].sort(([a], [b]) => compare(a, b)).map(([id, members]) => {
    const cols = Math.ceil(Math.sqrt(members.length))
    return { id, members, cols, rows: Math.ceil(members.length / cols) }
  })
  const gap = 1.7
  const area = blocks.reduce((sum, block) => sum + (block.cols + gap) * (block.rows + gap), 0)
  const rowWidth = Math.max(Math.sqrt(area) * 1.35, ...blocks.map(block => block.cols))
  const buildings: Building[] = []
  const districts: District[] = []
  const heightScale = 150 / Math.log1p(top[0]?.commits ?? 1)
  let x = 0
  let y = 0
  let rowDepth = 0
  let width = 0

  for (const { id, members, cols, rows } of blocks) {
    if (x > 0 && x + cols > rowWidth) {
      x = 0
      y += rowDepth + gap
      rowDepth = 0
    }
    let colorHash = 2166136261
    for (const character of id) colorHash = Math.imul(colorHash ^ character.codePointAt(0)!, 16777619)
    const colors = palette[(colorHash >>> 0) % palette.length]
    districts.push({ id, x, y, cols, rows, paths: members.length, colors })
    members.forEach((file, index) => {
      buildings.push({
        path: file.path,
        x: x + index % cols + (1 - FOOTPRINT) / 2,
        y: y + Math.floor(index / cols) + (1 - FOOTPRINT) / 2,
        colors,
      })
    })
    width = Math.max(width, x + cols)
    x += cols + gap
    rowDepth = Math.max(rowDepth, rows)
  }

  buildings.sort((a, b) => (a.x + a.y) - (b.x + b.y) || a.x - b.x)
  return { buildings, districts, width, depth: y + rowDepth, heightScale }
}

export const buildingHeight = (count: number, scale: number) => Math.log1p(count) * scale
export type Layout = ReturnType<typeof createLayout>
