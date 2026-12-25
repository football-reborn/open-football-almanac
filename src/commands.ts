// The validator's commands as functions: what `ofa` runs, and what a tool that writes almanacs calls. Each one refuses to
// write anything when the almanac is refused.
import path from 'node:path'
import { builtText, canonicalFiles } from './build.ts'
import type { Note, Refusal } from './codes.ts'
import { BUILT_FILE, SQLITE_FILE } from './read.ts'
import { readAlmanac, writeIfChanged } from './disk.ts'
import { buildReadResult, formatReadResult, validateReadResult } from './memory.ts'
import { MIGRATIONS, migrateRead, type Migration } from './migrate.ts'
import type { SizeReport } from './sizes.ts'
import { validateRead } from './validate.ts'

export interface CommandResult {
  refusals: Refusal[]
  notes: Note[]
  /** The files written, relative to the almanac's folder. */
  written: string[]
  sizes?: SizeReport
}

/** `ofa validate`: every refusal, the notes, and the size report of an almanac that passes. */
export function validateCommand(root: string): CommandResult {
  const result = validateReadResult(readAlmanac(root))
  return { refusals: result.refusals, notes: result.notes, written: [], ...(result.sizes ? { sizes: result.sizes } : {}) }
}

/** `ofa build`: writes build/almanac.json when its bytes change. */
export function buildCommand(root: string): CommandResult {
  const result = buildReadResult(readAlmanac(root))
  if (result.refusals.length) return { refusals: result.refusals, notes: result.notes, written: [] }
  const written = writeIfChanged(path.join(root, BUILT_FILE), result.text!) ? [BUILT_FILE] : []
  return { refusals: [], notes: result.notes, written, sizes: result.sizes }
}

/**
 * `ofa format`: rewrites every almanac file in the canonical form, writing only those whose bytes change. It needs every
 * file to be JSON in its place, not a valid almanac, so an author can format before fixing what the validator reports.
 */
export function formatCommand(root: string): CommandResult {
  const result = formatReadResult(readAlmanac(root))
  if (result.refusals.length || result.files.length === 0) return { refusals: result.refusals, notes: [], written: [] }
  const written = result.files
    .filter(({ file, text }) => writeIfChanged(path.join(root, file), text))
    .map(({ file }) => file)
  return { refusals: [], notes: [], written }
}

/**
 * `ofa sqlite`: writes the almanac as an SQLite database, by default to build/almanac.sqlite. node:sqlite loads only here,
 * so the other commands run without its warning.
 */
export async function sqliteCommand(root: string, out = path.join(root, SQLITE_FILE)): Promise<CommandResult> {
  const report = validateRead(readAlmanac(root), { build: false })
  if (report.refusals.length) return { refusals: report.refusals, notes: report.notes, written: [] }
  const { writeSqlite } = await import('./sqlite.ts')
  writeSqlite(report.files, out)
  return { refusals: [], notes: report.notes, written: [path.relative(root, out)] }
}

export interface MigrateResult { from: string | null; to: string; written: string[]; moved: string[]; refusals: Refusal[] }

/**
 * `ofa migrate`: brings an almanac of an older major version to the current one through the canonical writer, writing only
 * the files whose bytes change; when it writes a file, it rebuilds build/almanac.json if the folder holds one.
 */
export function migrate(root: string, chain: Record<number, Migration> = MIGRATIONS): MigrateResult {
  const read = readAlmanac(root)
  const result = migrateRead(read, chain)
  if (result.refusals.length) return { from: result.from, to: result.to, written: [], moved: result.moved, refusals: result.refusals }
  const written = canonicalFiles(result.files)
    .filter(({ file, text }) => writeIfChanged(path.join(root, file), text))
    .map(({ file }) => file)
  if (written.length && read.files.built !== undefined && writeIfChanged(path.join(root, BUILT_FILE), builtText(result.files))) written.push(BUILT_FILE)
  return { from: result.from, to: result.to, written, moved: result.moved, refusals: [] }
}
