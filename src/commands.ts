// The validator's commands as functions: what `ofa` runs, and what a tool that writes almanacs calls. Each one refuses to
// write anything when the almanac is refused.
import path from 'node:path'
import { builtText, canonicalFiles } from './build.ts'
import { writeIfChanged } from './canonical.ts'
import type { Note, Refusal } from './codes.ts'
import { BUILT_FILE, SQLITE_FILE, readAlmanac } from './read.ts'
import { sizeReport, type SizeReport } from './sizes.ts'
import { validate } from './validate.ts'

export interface CommandResult {
  refusals: Refusal[]
  notes: Note[]
  /** The files written, relative to the almanac's folder. */
  written: string[]
  sizes?: SizeReport
}

/** `ofa validate`: every refusal, the notes, and the size report of an almanac that passes. */
export function validateCommand(root: string): CommandResult {
  const report = validate(root)
  return { refusals: report.refusals, notes: report.notes, written: [], ...(report.refusals.length ? {} : { sizes: sizeReport(report.files) }) }
}

/** `ofa build`: writes build/almanac.json when its bytes change. */
export function buildCommand(root: string): CommandResult {
  const report = validate(root, { build: false })
  if (report.refusals.length) return { refusals: report.refusals, notes: report.notes, written: [] }
  const written = writeIfChanged(path.join(root, BUILT_FILE), builtText(report.files)) ? [BUILT_FILE] : []
  return { refusals: [], notes: report.notes, written, sizes: sizeReport(report.files) }
}

/**
 * `ofa format`: rewrites every almanac file in the canonical form, writing only those whose bytes change. It needs every
 * file to be JSON in its place, not a valid almanac, so an author can format before fixing what the validator reports.
 */
export function formatCommand(root: string): CommandResult {
  const { files, refusals } = readAlmanac(root)
  if (refusals.length || files.manifest === undefined) return { refusals, notes: [], written: [] }
  const written = canonicalFiles(files)
    .filter(({ file, text }) => writeIfChanged(path.join(root, file), text))
    .map(({ file }) => file)
  return { refusals: [], notes: [], written }
}

/**
 * `ofa sqlite`: writes the almanac as an SQLite database, by default to build/almanac.sqlite. node:sqlite loads only here,
 * so the other commands run without its warning.
 */
export async function sqliteCommand(root: string, out = path.join(root, SQLITE_FILE)): Promise<CommandResult> {
  const report = validate(root, { build: false })
  if (report.refusals.length) return { refusals: report.refusals, notes: report.notes, written: [] }
  const { writeSqlite } = await import('./sqlite.ts')
  writeSqlite(report.files, out)
  return { refusals: [], notes: report.notes, written: [path.relative(root, out)] }
}
