import { parseLog } from './log'

const districts = [
  ['src', 'app', 'router', 'hooks', 'search', 'render', 'store', 'format', 'types'],
  ['ui', 'shell', 'button', 'dialog', 'menu', 'timeline', 'tabs', 'forms', 'icons', 'toast', 'badge', 'panel'],
  ['tests', 'app', 'search', 'menu', 'fixtures', 'routing', 'dates', 'keyboard', 'layout'],
  ['assets', 'logo', 'night', 'paper', 'map', 'sign', 'cover', 'grain'],
  ['docs', 'guide', 'notes', 'getting started', 'release', 'roadmap', 'faq', 'design'],
  ['', 'README', 'index', 'package', 'LICENSE', 'vite.config'],
] as const

const paths = districts.flatMap(([district, ...names]) => names.map(name => {
  const extension = district === 'assets' ? '.png' : district === 'docs' || name === 'README' ? '.md' : '.ts'
  return (district ? district + '/' : '') + name + extension
}))

export function demoLog() {
  const records = Array.from({ length: 72 }, (_, index) => {
    const at = Date.UTC(2026, 0, index + 1, 12)
    const hash = (0xc17a0000 + index).toString(16) + '0'.repeat(32)
    const changes = paths.flatMap((path, file) => {
      if (index < file || (index !== file && (index * 11 + file * 7) % (4 + file % 11) !== 0)) return []
      return [path.endsWith('.png') ? '-\t-\t' + path : [3 + (index * 3 + file) % 58, (index + file) % 15, path].join('\t')]
    })
    return ['@@COMMIT@@' + [hash, new Date(at).toISOString().slice(0, 10), at / 1000].join('\t'), ...changes].join('\n')
  })
  return parseLog(records.reverse().join('\n'))
}
