export interface Change {
  path: string
  additions: bigint
  deletions: bigint
  binaryChanges: number
}

export interface Commit {
  hash: string
  date?: string
  timestamp?: number
  authorDate?: boolean
  changes: Change[]
}

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const EXPORT_COMMAND = 'git -c core.quotePath=false log --no-merges --no-renames --format="@@COMMIT@@%H%x09%cs%x09%ct" --numstat --output=git-city-input.txt'

const recommended = /^@@COMMIT@@([a-f\d]{40}|[a-f\d]{64})\t(\d{4}-\d{2}-\d{2})(?:\t(-?\d+))?$/i
const ordinary = /^commit ([a-f\d]{40}|[a-f\d]{64})(?:\s+\(.*\))?$/i
const maxCount = BigInt(Number.MAX_SAFE_INTEGER)
const newChange = (path: string): Change => ({ path, additions: 0n, deletions: 0n, binaryChanges: 0 })

function parseCount(field: string) {
  if (!/^\d+$/.test(field)) return undefined
  const digits = field.replace(/^0+(?=\d)/, '')
  if (digits.length > 16) return undefined
  const count = BigInt(digits)
  return count <= maxCount ? count : undefined
}

export function parseLog(input: string) {
  const commits: Commit[] = []
  const seen = new Set<string>()
  let commit: Commit | undefined
  let changes = new Map<string, Change>()
  let mode: 'recommended' | 'ordinary' | 'skip' | undefined
  let warnings = 0
  let renames = 0

  for (const line of input.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue
    if (line.startsWith('@@COMMIT@@') || line.startsWith('commit ')) {
      const custom = recommended.exec(line)
      const standard = custom ? null : ordinary.exec(line)
      const hash = (custom?.[1] ?? standard?.[1])?.toLowerCase()
      commit = undefined
      mode = 'skip'
      if (!hash) {
        warnings++
        continue
      }
      if (seen.has(hash)) continue
      seen.add(hash)
      mode = custom ? 'recommended' : 'ordinary'
      commit = { hash, changes: [] }
      changes = new Map()
      if (custom) {
        const date = custom[2]
        const midnight = Date.parse(date + 'T00:00:00Z')
        if (Number.isFinite(midnight) && new Date(midnight).toISOString().slice(0, 10) === date) {
          const timestamp = custom[3] === undefined ? midnight / 1000 : Number(custom[3])
          commit.date = date
          if (Number.isSafeInteger(timestamp) && Math.abs(timestamp) <= 8.64e12) commit.timestamp = timestamp
        }
        if (commit.timestamp === undefined) warnings++
      }
      commits.push(commit)
      continue
    }

    if (mode === 'skip') continue
    if (mode === 'ordinary') {
      if (/^Date:\s+/.test(line)) {
        // Git's default author date includes a UTC offset. ISO and RFC dates are accepted too.
        const dateText = line.slice(5).trim()
        const zone = /(?:([+-])(\d{2}):?(\d{2})|Z|GMT|UTC)$/i.exec(dateText)
        const defaultDate = /^(\w{3}) (\w{3})\s+(\d{1,2}) (\d{2}:\d{2}:\d{2}) (\d{4}) (.+)$/.exec(dateText)
        const normalized = defaultDate
          ? defaultDate[1] + ', ' + defaultDate[3].padStart(2, '0') + ' ' + defaultDate[2] + ' ' + defaultDate[5] + ' ' + defaultDate[4] + ' ' + defaultDate[6]
          : dateText
        const milliseconds = zone ? Date.parse(normalized) : NaN
        if (commit && Number.isFinite(milliseconds)) {
          const offset = zone?.[1] ? (Number(zone[2]) * 60 + Number(zone[3])) * (zone[1] === '-' ? -1 : 1) : 0
          commit.timestamp = milliseconds / 1000
          commit.date = new Date(milliseconds + offset * 60_000).toISOString().slice(0, 10)
          commit.authorDate = true
        }
        continue
      }
      if (/^(?:Author|AuthorDate|Commit|CommitDate|Merge|Refs|Notes):|^ {4}/.test(line)) continue
    }

    const fields = /^([^\t]*)\t([^\t]*)\t([\s\S]*)$/.exec(line)
    if (!commit || !fields || !fields[3] || fields[3].includes('\0')) {
      warnings++
      continue
    }
    const [, added, removed, path] = fields
    const binary = added === '-' && removed === '-'
    const additions = binary ? 0n : parseCount(added)
    const deletions = binary ? 0n : parseCount(removed)
    if (additions === undefined || deletions === undefined) {
      warnings++
      continue
    }
    if (mode === 'ordinary' && path.includes('=>')) renames++
    let change = changes.get(path)
    if (!change) {
      change = newChange(path)
      changes.set(path, change)
      commit.changes.push(change)
    }
    change.additions += additions
    change.deletions += deletions
    change.binaryChanges += Number(binary)
  }

  if (!commits.length) {
    throw new Error('コミットヘッダーが見つかりません。入力方法のコマンドで、UTF-8 の Git ログを作成してください。')
  }
  return { commits, warnings, renames }
}

export function orderCommits(log: readonly Commit[]) {
  const commits = [...log].reverse()
  const approximate = commits.some(commit => commit.timestamp === undefined)
  if (!approximate) commits.sort((a, b) => a.timestamp! - b.timestamp!)
  return { commits, approximate, usesAuthorDates: commits.some(commit => commit.authorDate) }
}

export type ParsedLog = ReturnType<typeof parseLog>
