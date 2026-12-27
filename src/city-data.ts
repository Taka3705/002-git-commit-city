import { aggregateHistory, createCursor } from './history'
import { createLayout } from './layout'
import { orderCommits, type ParsedLog } from './log'

export function prepareCity(log: ParsedLog, label: string) {
  const ordered = orderCommits(log.commits)
  const files = aggregateHistory(ordered.commits)
  return {
    label,
    ...ordered,
    warnings: log.warnings,
    renames: log.renames,
    layout: createLayout(files),
    cursor: createCursor(ordered.commits, files),
  }
}

export type CityData = ReturnType<typeof prepareCity>
