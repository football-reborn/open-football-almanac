// `ofa migrate`: brings an almanac of an older major version to the current one. Only a major version needs a migration
// (docs/format.md, Versioning); 1.0 is the first, so the chain is empty until a 2.0 exists. Each step takes the files of
// one major version and returns those of the next. The result is written through the canonical writer, and only the
// files whose bytes change are written; when it writes a file, it rebuilds build/almanac.json if the folder holds one.
//
// One rewrite runs on every 1.x almanac as well: three fields of one application sat in the format's drafts of 1.0 and
// left it before 1.0 was published (`moveGameFields`).
import path from 'node:path'
import { writeIfChanged, byCodePoint } from './canonical.ts'
import { builtText, canonicalFiles } from './build.ts'
import type { Refusal } from './codes.ts'
import { BUILT_FILE, readAlmanac, type AlmanacFiles } from './read.ts'
import { FORMAT_MAJOR, FORMAT_VERSION, validateFiles, versionOf } from './validate.ts'

/** A step from one major version to the next: it rewrites the files' content and sets the manifest's formatVersion. */
export type Migration = (files: AlmanacFiles) => AlmanacFiles

/** The chain of migrations, by the major version each starts from. */
export const MIGRATIONS: Record<number, Migration> = {}

/**
 * The fields of Football Reborn that the drafts of 1.0 held at the top of a file: a person's `dnaCode`, a club's
 * `cloneName` and `cloneShortName`. They belong to that application, so they live under its key in `extensions`.
 */
export const GAME_FIELDS_OF_1_0 = { key: 'footballReborn', people: ['dnaCode'], clubs: ['cloneName', 'cloneShortName'] } as const

type Doc = Record<string, unknown>
const isDoc = (v: unknown): v is Doc => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * Moves the fields of GAME_FIELDS_OF_1_0 from the top of each file into `extensions.footballReborn`, replacing a value of the
 * same name already there, and adds the members it moved to the manifest's `buildExtensions`, so the built file carries them
 * as it did. Changes the files in place and returns the members moved; a folder already moved gives none and is unchanged.
 */
export function moveGameFields(files: AlmanacFiles): string[] {
  const { key } = GAME_FIELDS_OF_1_0
  const moved = new Set<string>()
  for (const folder of ['people', 'clubs'] as const) {
    for (const file of files[folder].values()) {
      if (!isDoc(file)) continue
      for (const field of GAME_FIELDS_OF_1_0[folder]) {
        if (!Object.hasOwn(file, field)) continue
        const extensions = isDoc(file.extensions) ? file.extensions : (file.extensions = {})
        if (extensions[key] !== undefined && !isDoc(extensions[key])) continue
        const ours = (extensions[key] ??= {}) as Doc
        ours[field] = file[field]
        delete file[field]
        moved.add(field)
      }
    }
  }
  if (moved.size && isDoc(files.manifest)) {
    const manifest = files.manifest
    const rule = isDoc(manifest.buildExtensions) ? manifest.buildExtensions : (manifest.buildExtensions = {})
    const listed = Array.isArray(rule[key]) ? (rule[key] as unknown[]) : []
    rule[key] = [...new Set([...listed, ...moved])].sort((a, b) => byCodePoint(String(a), String(b)))
  }
  return [...moved].sort(byCodePoint)
}

export interface MigrateResult { from: string | null; to: string; written: string[]; moved: string[]; refusals: Refusal[] }

export function migrate(root: string, chain: Record<number, Migration> = MIGRATIONS): MigrateResult {
  const { files, refusals } = readAlmanac(root)
  const version = versionOf(files.manifest)
  const from = version ? `${version.major}.${version.minor}` : null
  const refuse = (message: string): MigrateResult => ({
    from,
    to: FORMAT_VERSION,
    written: [],
    moved: [],
    refusals: [...refusals, { code: 'format-version', file: 'manifest.json', pointer: '/formatVersion', message }],
  })
  if (refusals.length) return { from, to: FORMAT_VERSION, written: [], moved: [], refusals }
  if (!version) return refuse('cannot be read: write it as MAJOR.MINOR, such as 1.1')
  if (version.major > FORMAT_MAJOR) return refuse(`${from} is newer than this validator, which reads ${FORMAT_MAJOR}.x`)

  let current = files
  for (let major = version.major; major < FORMAT_MAJOR; major++) {
    const step = chain[major]
    if (!step) return refuse(`no migration leads from ${major}.x to ${major + 1}.0`)
    current = step(current)
  }
  const moved = moveGameFields(current)
  // Refuse to write a result the current version would refuse; the almanac on disk stays as it was.
  const check = validateFiles(current, { build: false })
  if (check.refusals.length) return { from, to: FORMAT_VERSION, written: [], moved: [], refusals: check.refusals }
  const written = canonicalFiles(current)
    .filter(({ file, text }) => writeIfChanged(path.join(root, file), text))
    .map(({ file }) => file)
  if (written.length && files.built !== undefined && writeIfChanged(path.join(root, BUILT_FILE), builtText(current))) written.push(BUILT_FILE)
  const after = versionOf(current.manifest)
  return { from, to: after ? `${after.major}.${after.minor}` : FORMAT_VERSION, written, moved, refusals: [] }
}
