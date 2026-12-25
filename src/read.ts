// Reads an almanac's folder: manifest.json, people/, clubs/, nations/ and build/almanac.json. It reads no file it does not
// own, follows no link, opens nothing over its size limit, and reports each problem as a refusal instead of throwing.
// Anything else at the top of the folder (a README, a licence, .git) is the repository's and is left alone.
import fs from 'node:fs'
import path from 'node:path'
import type { Refusal } from './codes.ts'
import { listOf, type FileKind } from './schema.ts'

export const MAX_FILE_BYTES = 1024 * 1024
export const MAX_BUILT_BYTES = 512 * 1024 * 1024
export const BUILT_FILE = 'build/almanac.json'
export const SQLITE_FILE = 'build/almanac.sqlite'

/** The folders of an almanac, the kind of file each holds, and how a file's name is checked. */
export const FOLDERS = { people: 'person', clubs: 'club', nations: 'nation' } as const satisfies Record<string, FileKind>
export type Folder = keyof typeof FOLDERS

const PERSON_ID = /^([a-z0-9]+-)+[0-9]{4}(-[2-9]|-[1-9][0-9]+)?$/
const CLUB_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
let countries: Set<string> | null = null
/** Whether a code is one of the format's countries (docs/format.md, Countries). */
export const isCountry = (code: string) => (countries ??= new Set(listOf('person', 'nationality'))).has(code)

/** Whether a file name (without .json) is a valid id for its folder. */
export function validId(folder: Folder, id: string): boolean {
  if (id.length > 80) return false
  if (folder === 'people') return PERSON_ID.test(id)
  if (folder === 'clubs') return CLUB_ID.test(id)
  return isCountry(id)
}

/** An almanac as read from its folder: each file's parsed content by id; absent or unreadable files are left out. */
export interface AlmanacFiles {
  manifest?: unknown
  people: Map<string, unknown>
  clubs: Map<string, unknown>
  nations: Map<string, unknown>
  /** build/almanac.json's text, when present. */
  built?: string
}

/** The path, relative to the almanac's folder, of a file of a folder. */
export const fileOf = (folder: Folder, id: string) => `${folder}/${id}.json`

function parse(text: Buffer, file: string, refusals: Refusal[]): unknown {
  let decoded: string
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(text)
  } catch {
    refusals.push({ code: 'not-json', file, pointer: '', message: 'is not UTF-8 text' })
    return undefined
  }
  try {
    return JSON.parse(decoded)
  } catch (error) {
    refusals.push({ code: 'not-json', file, pointer: '', message: `is not JSON: ${(error as Error).message}` })
    return undefined
  }
}

/** Reads a regular file of at most `limit` bytes; refuses a link, a folder or a larger file. */
function readOwned(root: string, file: string, limit: number, refusals: Refusal[]): Buffer | undefined {
  const full = path.join(root, file)
  const stat = fs.lstatSync(full)
  if (stat.isSymbolicLink()) {
    refusals.push({ code: 'layout', file, pointer: '', message: 'is a link: an almanac holds plain files only' })
    return undefined
  }
  if (!stat.isFile()) {
    refusals.push({ code: 'layout', file, pointer: '', message: 'is not a file' })
    return undefined
  }
  if (stat.size > limit) {
    refusals.push({ code: 'too-large', file, pointer: '', message: `is ${stat.size} bytes, at most ${limit}` })
    return undefined
  }
  return fs.readFileSync(full)
}

const exists = (full: string) => {
  try {
    fs.lstatSync(full)
    return true
  } catch {
    return false
  }
}

/** Reads the almanac at `root`. The refusals cover the folder's layout and files that cannot be read as JSON. */
export function readAlmanac(root: string): { files: AlmanacFiles; refusals: Refusal[] } {
  const refusals: Refusal[] = []
  const files: AlmanacFiles = { people: new Map(), clubs: new Map(), nations: new Map() }
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    refusals.push({ code: 'layout', file: '.', pointer: '', message: `${root} is not a folder` })
    return { files, refusals }
  }

  if (exists(path.join(root, 'manifest.json'))) {
    const bytes = readOwned(root, 'manifest.json', MAX_FILE_BYTES, refusals)
    if (bytes) files.manifest = parse(bytes, 'manifest.json', refusals)
  } else {
    refusals.push({ code: 'layout', file: 'manifest.json', pointer: '', message: 'is absent: every almanac has one' })
  }

  for (const folder of Object.keys(FOLDERS) as Folder[]) {
    const dir = path.join(root, folder)
    if (!exists(dir)) continue
    if (!fs.lstatSync(dir).isDirectory()) {
      refusals.push({ code: 'layout', file: folder, pointer: '', message: 'is not a folder' })
      continue
    }
    for (const name of fs.readdirSync(dir).sort()) {
      const file = `${folder}/${name}`
      if (!name.endsWith('.json') || name.startsWith('.')) {
        refusals.push({ code: 'layout', file, pointer: '', message: `is not an almanac file: ${folder}/ holds <id>.json files only` })
        continue
      }
      const id = name.slice(0, -'.json'.length)
      const bytes = readOwned(root, file, MAX_FILE_BYTES, refusals)
      if (!bytes) continue
      if (!validId(folder, id)) {
        refusals.push({
          code: 'id',
          file,
          pointer: '',
          message: folder === 'nations' ? `${id} is not a country code of the format` : `${id} is not an id: lowercase a-z, digits and single hyphens${folder === 'people' ? ', ending in the birth year' : ''}`,
        })
      }
      const value = parse(bytes, file, refusals)
      if (value !== undefined) files[folder].set(id, value)
    }
  }

  const buildDir = path.join(root, 'build')
  if (exists(buildDir)) {
    if (!fs.lstatSync(buildDir).isDirectory()) refusals.push({ code: 'layout', file: 'build', pointer: '', message: 'is not a folder' })
    else {
      for (const name of fs.readdirSync(buildDir).sort()) {
        const file = `build/${name}`
        if (file === BUILT_FILE) {
          const bytes = readOwned(root, file, MAX_BUILT_BYTES, refusals)
          if (bytes) files.built = bytes.toString('utf8')
        } else if (file !== SQLITE_FILE) {
          refusals.push({ code: 'layout', file, pointer: '', message: 'is not a file of the build: build/ holds almanac.json and, made on request, almanac.sqlite' })
        }
      }
    }
  }
  return { files, refusals }
}
