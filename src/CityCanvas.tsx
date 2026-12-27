import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { drawCity, hitTest, type HitArea, type Point } from './draw'
import { buildingHeight, type Layout } from './layout'

interface Props {
  layout: Layout
  counts: ReadonlyMap<string, number>
  selected?: string
  hovered?: string
  duration: number
  onHover: (path?: string) => void
  onSelect: (path?: string) => void
}

interface Growth {
  from: number
  to: number
  start: number
  duration: number
}

function fraction(growth: Growth, now: number) {
  return growth.duration ? Math.min(1, (now - growth.start) / growth.duration) : 1
}

function currentHeight(growth: Growth, now: number) {
  const progress = fraction(growth, now)
  return growth.from + (growth.to - growth.from) * (1 - (1 - progress) ** 2)
}

export function CityCanvas(props: Props) {
  const { layout, counts, duration, hovered, selected, onHover, onSelect } = props
  const canvas = useRef<HTMLCanvasElement>(null)
  const areas = useRef<HitArea[]>([])
  const pointer = useRef<Point | undefined>(undefined)
  const growth = useRef(new Map<string, Growth>())
  const paint = useRef<() => void>(() => {})
  const active = useRef<string | undefined>(undefined)

  useLayoutEffect(() => {
    const element = canvas.current!
    const ctx = element.getContext('2d')
    if (!ctx) return

    let frame = 0
    const render = (now: number) => {
      const { width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const dpr = Math.min(window.devicePixelRatio || 1, 3)
      const pixelsX = Math.round(width * dpr)
      const pixelsY = Math.round(height * dpr)
      if (element.width !== pixelsX) element.width = pixelsX
      if (element.height !== pixelsY) element.height = pixelsY
      ctx.setTransform(pixelsX / width, 0, 0, pixelsY / height, 0, 0)
      let animating = false

      areas.current = drawCity(ctx, layout, width, height, path => {
        const motion = growth.current.get(path)
        if (!motion) return { visible: false, height: 0, glow: 0 }
        const progress = fraction(motion, now)
        animating ||= progress < 1
        return { visible: true, height: currentHeight(motion, now), glow: 1 - progress }
      }, active.current)
      if (pointer.current) onHover(hitTest(areas.current, pointer.current))
      if (animating) frame = requestAnimationFrame(render)
    }

    paint.current = () => {
      cancelAnimationFrame(frame)
      render(performance.now())
    }
    const resize = new ResizeObserver(paint.current)
    resize.observe(element)
    window.addEventListener('resize', paint.current)
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const reduceMotion = () => {
      if (!motionQuery.matches) return
      for (const motion of growth.current.values()) motion.duration = 0
      paint.current()
    }
    motionQuery.addEventListener('change', reduceMotion)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', paint.current)
      motionQuery.removeEventListener('change', reduceMotion)
      cancelAnimationFrame(frame)
    }
  }, [layout, onHover])

  useLayoutEffect(() => {
    const now = performance.now()
    const animate = duration > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const building of layout.buildings) {
      const path = building.path
      const count = counts.get(path)
      if (!count) {
        growth.current.delete(path)
        continue
      }
      const to = buildingHeight(count, layout.heightScale)
      const previous = growth.current.get(path)
      if (animate && previous?.to === to) continue
      const from = previous ? currentHeight(previous, now) : 0
      growth.current.set(path, { from, to, start: now, duration: animate ? duration : 0 })
    }
    paint.current()
  }, [counts, duration, layout])

  useLayoutEffect(() => {
    active.current = hovered ?? selected
    paint.current()
  }, [hovered, selected])

  function canvasPoint(event: MouseEvent<HTMLCanvasElement> | PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
  }

  return (
    <canvas
      ref={canvas}
      aria-label="Git 履歴のアイソメトリック都市。ファイル一覧からも詳細を選択できます。"
      onPointerMove={event => {
        if (event.pointerType === 'touch') return
        pointer.current = canvasPoint(event)
        onHover(hitTest(areas.current, pointer.current))
      }}
      onPointerLeave={() => {
        pointer.current = undefined
        onHover()
      }}
      onClick={event => {
        onSelect(hitTest(areas.current, canvasPoint(event)))
      }}
    />
  )
}
