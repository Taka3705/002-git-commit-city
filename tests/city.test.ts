import { describe, expect, it } from 'vitest'
import { prepareCity } from '../src/city-data'
import { buildingFaces, cityCamera, drawCity, hitTest, project } from '../src/draw'
import { aggregateHistory } from '../src/history'
import { buildingHeight, createLayout } from '../src/layout'
import { parseLog } from '../src/log'
import { initialPlayback, updatePlayback } from '../src/playback'

const record = (id: number, ...rows: string[]) =>
  ['@@COMMIT@@' + id.toString(16).padStart(40, '0') + '\t2026-01-01\t' + id, ...rows].join('\n')
const fixture = () => parseLog([
  record(4, '3\t5\tdocs/read me', '1\t2\troot.txt'),
  record(3),
  record(2, '-\t-\tdocs/read me', '3\t2\tsrc/file.ts'),
  record(1, '5\t2\tdocs/read me'),
].join('\n'))

describe('timeline and layout', () => {
  it('seeks empty → first appearance → growth, retains files and reproduces exact totals', () => {
    const log = fixture()
    const city = prepareCity(log, 'test')
    const { cursor, layout } = city
    const before = createLayout(aggregateHistory(log.commits))
    expect(cursor.index).toBe(4)
    cursor.seek(0)
    expect(cursor.files.size).toBe(0)
    cursor.advance(1)
    const first = cursor.files.get('docs/read me')!
    expect(first).toMatchObject({ commits: 1, additions: 5n, deletions: 2n, binaryChanges: 0 })
    const initialHeight = buildingHeight(first.commits, layout.heightScale)
    cursor.advance(2)
    expect(cursor.files.size).toBe(2)
    expect(cursor.files.get('docs/read me')).toMatchObject({ commits: 2, additions: 5n, deletions: 2n, binaryChanges: 1 })
    expect(buildingHeight(first.commits, layout.heightScale)).toBeGreaterThan(initialHeight)
    cursor.advance(3)
    expect(cursor.files.size).toBe(2)
    cursor.advance(4)
    expect(cursor.files).toEqual(aggregateHistory(log.commits))
    expect(cursor.files.get('docs/read me')).toMatchObject({ commits: 3, additions: 8n, deletions: 7n, binaryChanges: 1 })
    expect(layout).toEqual(before)
    cursor.seek(2)
    expect(cursor.files.get('docs/read me')).toMatchObject({ commits: 2, additions: 5n, deletions: 2n, binaryChanges: 1 })
    cursor.seek(4)
    expect(cursor.files).toEqual(aggregateHistory(log.commits))
  })

  it('fixes the top 200 by final rank and retains off-map files in the totals', () => {
    const rows = Array.from({ length: 205 }, (_, index) => '1\t0\tsrc/file-' + index.toString().padStart(3, '0'))
    const log = parseLog([
      record(3, rows[204]),
      record(2, ...rows.slice(0, 204).reverse()),
      record(1, rows[200], rows[204]),
    ].join('\n'))
    const city = prepareCity(log, 'test')
    const { cursor, layout } = city
    const paths = layout.buildings.map(building => building.path)
    expect(paths).toHaveLength(200)
    expect(paths).toContain('src/file-204')
    expect(paths).toContain('src/file-200')
    expect(paths).toContain('src/file-197')
    expect(paths).not.toContain('src/file-198')
    expect(cursor.files.size).toBe(205)
    cursor.seek(1)
    expect(cursor.files.size).toBe(2)
    expect(layout.buildings.map(building => building.path)).toEqual(paths)
    cursor.advance(2)
    expect(cursor.files.size).toBe(205)
    expect(cursor.files.get('src/file-203')?.commits).toBe(1)
    cursor.advance(3)
    expect(cursor.files).toEqual(aggregateHistory(log.commits))
    expect(createLayout(aggregateHistory(log.commits))).toEqual(layout)
  })

  it('separates root, directory districts and deterministic depth order', () => {
    const files = aggregateHistory(fixture().commits)
    const layout = createLayout(files)
    expect(layout.districts.map(district => district.id)).toEqual(['', 'docs', 'src'])
    expect(layout.districts[0].x + layout.districts[0].cols).toBeLessThan(layout.districts[1].x)
    expect(layout).toEqual(createLayout(new Map([...files].reverse())))
  })

  it('plays from the beginning, pauses, resumes, changes rate, seeks, and stops at the end', () => {
    const length = 4
    let state = initialPlayback(length)
    const dispatch = (action: Parameters<typeof updatePlayback>[2]) => { state = updatePlayback(state, length, action) }
    expect(state).toEqual({ index: 4, playing: false, speed: 1 })
    dispatch({ type: 'toggle' })
    expect(state).toMatchObject({ index: 0, playing: true })
    dispatch({ type: 'tick', steps: 2 })
    dispatch({ type: 'toggle' })
    dispatch({ type: 'tick', steps: 2 })
    expect(state).toMatchObject({ index: 2, playing: false })
    dispatch({ type: 'speed', speed: 4 })
    dispatch({ type: 'toggle' })
    expect(state).toEqual({ index: 2, playing: true, speed: 4 })
    dispatch({ type: 'tick', steps: 30 })
    expect(state).toEqual({ index: 4, playing: false, speed: 4 })
    dispatch({ type: 'seek', index: 1 })
    expect(state).toMatchObject({ index: 1, playing: false })
    dispatch({ type: 'seek', index: 0 })
    expect(state).toMatchObject({ index: 0, playing: false })
  })

  it('starts a replacement dataset stopped at its own endpoint and resets speed', () => {
    const prior = prepareCity(fixture(), 'prior')
    const state = updatePlayback(initialPlayback(4), 4, { type: 'toggle' })
    prior.cursor.seek(state.index)
    prior.cursor.advance(1)
    const replacement = prepareCity(parseLog(record(9, '-\t-\timage.png')), 'new')
    expect(initialPlayback(replacement.commits.length)).toEqual({ index: 1, playing: false, speed: 1 })
    expect(replacement.cursor.files.has('docs/read me')).toBe(false)
    expect(prior.cursor.files.has('image.png')).toBe(false)
  })
})

describe('Canvas hit areas', () => {
  it('picks top and side faces and selects the last drawn building where they overlap', () => {
    const tall = { path: 'tall', faces: buildingFaces(0, 0, 80) }
    const short = { path: 'short', faces: buildingFaces(0, 0, 20) }
    expect(hitTest([tall, short], project(0.3, 0.3, 80))).toBe('tall')
    expect(hitTest([tall, short], project(0.3, 0.3, 20))).toBe('short')
    expect(hitTest([tall], project(0.73, 0.3, 18))).toBe('tall')
    expect(hitTest([tall, short], { x: 300, y: 500 })).toBeUndefined()
  })

  it('uses the animated height for hit geometry with the fixed camera on a 375px viewport', () => {
    const { layout } = prepareCity(fixture(), 'test')
    const building = layout.buildings[0]
    const noop = () => {}
    const ctx = {
      clearRect: noop, save: noop, translate: noop, scale: noop, restore: noop,
      beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop,
    } as unknown as CanvasRenderingContext2D
    const camera = cityCamera(layout, 375, 300)
    const point = project(building.x + 0.3, building.y + 0.3, 120)
    const roof = { x: camera.x + point.x * camera.scale, y: camera.y + point.y * camera.scale }
    const frame = (height: number) => drawCity(ctx, layout, 375, 300, path => ({
      height, glow: 0, visible: path === building.path,
    }))
    expect(hitTest(frame(120), roof)).toBe(building.path)
    expect(hitTest(frame(20), roof)).toBeUndefined()
    expect(hitTest(frame(0), roof)).toBeUndefined()
  })
})
