import type { Commit, Change } from './log'

export interface FileStats extends Change {
  commits: number
}

export function applyCommit(files: Map<string, FileStats>, commit: Commit) {
  for (const change of commit.changes) {
    const current = files.get(change.path)
    if (current) {
      current.commits++
      current.additions += change.additions
      current.deletions += change.deletions
      current.binaryChanges += change.binaryChanges
    } else {
      files.set(change.path, { ...change, commits: 1 })
    }
  }
}

export function aggregateHistory(commits: readonly Commit[]) {
  const files = new Map<string, FileStats>()
  for (const commit of commits) applyCommit(files, commit)
  return files
}

export function createCursor(commits: readonly Commit[], finalFiles: Map<string, FileStats>) {
  let files = finalFiles
  let index = commits.length

  return {
    get index() { return index },
    get files(): ReadonlyMap<string, FileStats> { return files },
    seek(target: number) {
      if (target === index) return
      if (target === commits.length) {
        files = finalFiles
        index = target
        return
      }
      if (target < index) {
        files = new Map()
        index = 0
      }
      while (index < target) applyCommit(files, commits[index++])
    },
    advance(target: number) {
      while (index < target) applyCommit(files, commits[index++])
    },
  }
}
