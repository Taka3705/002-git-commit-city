import { describe, expect, it } from 'vitest'
import { aggregateHistory } from '../src/history'
import { orderCommits, parseLog } from '../src/log'

const a = 'a'.repeat(40)
const b = 'b'.repeat(40)
const c = 'c'.repeat(64)
const custom = (hash: string, date = '2026-01-01', time?: number) =>
  '@@COMMIT@@' + [hash, date, ...(time === undefined ? [] : [time])].join('\t')

describe('Git log parser', () => {
  it('reads BOM, CRLF, 40/64 digit SHAs, empty commits and exact paths', () => {
    const path = 'docs/日本語の\tファイル.md '
    const input = '\uFEFF' + [custom(c), '2\t3\t' + path, '1\t0\t  ', '', custom(a)].join('\r\n')
    const { commits, warnings } = parseLog(input)
    expect(warnings).toBe(0)
    expect(commits).toMatchObject([
      { hash: c, changes: [{ path, additions: 2n, deletions: 3n }, { path: '  ', additions: 1n, deletions: 0n }] },
      { hash: a, changes: [] },
    ])
  })

  it('counts each SHA and path once per commit while summing valid numstat rows', () => {
    const parsed = parseLog([
      custom(a), '3\t4\tapp.ts', '2\t1\tapp.ts', '-\t-\tapp.ts',
      custom(b), '0\t3\tapp.ts', '-\t-\tassets/photo.png',
      custom(a.toUpperCase()), '999\t999\tapp.ts',
    ].join('\n'))
    expect(parsed.commits).toHaveLength(2)
    expect([...aggregateHistory(parsed.commits).values()]).toEqual([
      { path: 'app.ts', commits: 2, additions: 5n, deletions: 8n, binaryChanges: 1 },
      { path: 'assets/photo.png', commits: 1, additions: 0n, deletions: 0n, binaryChanges: 1 },
    ])
  })

  it('counts invalid statistics, rejects mixed binary and normal fields, and sums exactly', () => {
    const parsed = parseLog([
      custom(a), '0\t-\tfile', '1.2\t1\tfile', '-1\t2\tfile', '1\t1\t',
      '\t1\tfile', '9007199254740992\t1\tfile', '2\t2\tfile\0invalid', 'not a row',
      '9007199254740991\t0\tfile', '0000000000000000010\t0\tfile',
    ].join('\n'))
    expect(parsed.warnings).toBe(8)
    expect(parsed.commits[0].changes).toEqual([{ path: 'file', additions: 9007199254741001n, deletions: 0n, binaryChanges: 0 }])
  })

  it('skips statistics under a malformed header and resumes at the next valid one', () => {
    const parsed = parseLog([
      custom(a), '1\t0\ta', '@@COMMIT@@wrong', '4\t4\tignored', custom(b), '3\t0\tb',
    ].join('\n'))
    expect(parsed.warnings).toBe(1)
    expect(parsed.commits.map(commit => commit.changes.map(change => change.path))).toEqual([['a'], ['b']])
  })

  it.each(['', '\uFEFF \r\n', '3\t2\tfile', 'commit nope\n3\t2\tfile'])('rejects input with no usable header (%j)', input => {
    expect(() => parseLog(input)).toThrow('コミットヘッダーが見つかりません')
  })

  it('parses ordinary Git metadata and ignores an indented message that resembles numstat', () => {
    const parsed = parseLog([
      'commit ' + a + ' (HEAD -> main)',
      'Author: Fictional Person <fake@example.invalid>',
      'Date:   Sun Feb 1 00:30:00 2026 +0900',
      '', '    1\t4\tfake message', '    commit ' + b, '',
      '1\t0\tdocs/old name => new name.md',
      '2\t3\tfile\twith\ttabs',
      'commit ' + b, 'Date:   Sat Jan 31 12:00:00 2026 +0900', '8\t4\tfile.txt',
    ].join('\n'))
    expect(parsed.warnings).toBe(0)
    expect(parsed.renames).toBe(1)
    expect(parsed.commits[0].changes.map(change => change.path)).toEqual(['docs/old name => new name.md', 'file\twith\ttabs'])
    expect(parsed.commits[0]).toMatchObject({ date: '2026-02-01', timestamp: Date.UTC(2026, 0, 31, 15, 30) / 1000, authorDate: true })
    expect(orderCommits(parsed.commits)).toMatchObject({ usesAuthorDates: true, approximate: false })
  })

  it('sorts by Unix seconds or UTC midnight and reverses input order on ties', () => {
    const parsed = parseLog([
      custom(a, '2026-01-01', 1767225600),
      custom(b, '2026-01-02', 1767312000),
      custom(c, '2026-01-01'),
    ].join('\n'))
    expect(orderCommits(parsed.commits).commits.map(commit => commit.hash)).toEqual([c, a, b])
  })

  it('falls back to the complete reversed source order if one timestamp is missing', () => {
    const parsed = parseLog([
      custom(a, '2026-01-01'), 'commit ' + b, 'Date:   invalid date', custom(c, '2026-02-31'),
    ].join('\n'))
    const ordered = orderCommits(parsed.commits)
    expect(ordered.approximate).toBe(true)
    expect(ordered.commits.map(commit => commit.hash)).toEqual([c, b, a])
    expect(ordered.commits.map(commit => commit.date)).toEqual([undefined, undefined, '2026-01-01'])
  })
})
