// The folder side of the library: the schemas' directory, writing a file when its bytes change, and reading an almanac
// from its folder into the same source the in-memory reader uses.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Refusal } from './codes.ts'
import {
  BUILT_FILE,
  FOLDERS,
  MAX_BUILT_BYTES,
  MAX_FILE_BYTES,
  SQLITE_FILE,
  readFiles,
  type AlmanacFiles,
  type FileContent,
  type Folder,
  type Unread,
} from './read.ts'
import { validateRead, type Report } from './validate.ts'

export const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'schemas')

/**
 * Writes `text` to `file` only when its bytes differ from what is there, through a temporary file and a rename, so a reader
 * never sees half a file. Returns whether it wrote.
 */
export function writeIfChanged(file: string, text: string): boolean {
  const bytes = Buffer.from(text, 'utf8')
  try {
    if (fs.readFileSync(file).equals(bytes)) return false
  } catch (error) {
    if ((error as { code?: string }).code !== 'ENOENT') throw error
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(temp, bytes)
  fs.renameSync(temp, file)
  return true
}

const lstat = (full: string): fs.Stats | null => {
  try {
    return fs.lstatSync(full)
  } catch {
    return null
  }
}

/** Lists the paths the format owns, without following links, reading past a size limit or opening files refused by name. */
export function readFolder(root: string): Map<string, FileContent | Unread> {
  const out = new Map<string, FileContent | Unread>()
  const readOwned = (full: string, file: string, limit: number) => {
    const stat = lstat(full)
    if (!stat) return
    if (stat.isSymbolicLink()) out.set(file, { unread: 'link' })
    else if (!stat.isFile()) out.set(file, { unread: 'not-a-file' })
    else if (stat.size > limit) out.set(file, { unread: 'too-large', bytes: stat.size })
    else out.set(file, fs.readFileSync(full))
  }
  const listOnly = (full: string, file: string) => {
    const stat = lstat(full)
    if (!stat) return
    if (stat.isSymbolicLink()) out.set(file, { unread: 'link' })
    else if (!stat.isFile()) out.set(file, { unread: 'not-a-file' })
    else out.set(file, '')
  }

  readOwned(path.join(root, 'manifest.json'), 'manifest.json', MAX_FILE_BYTES)

  for (const folder of Object.keys(FOLDERS) as Folder[]) {
    const dir = path.join(root, folder)
    const stat = lstat(dir)
    if (!stat) continue
    if (stat.isSymbolicLink()) {
      out.set(folder, { unread: 'link' })
      continue
    }
    if (!stat.isDirectory()) {
      out.set(folder, { unread: 'not-a-file' })
      continue
    }
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name)
      const file = `${folder}/${name}`
      if (!name.endsWith('.json') || name.startsWith('.')) listOnly(full, file)
      else readOwned(full, file, MAX_FILE_BYTES)
    }
  }

  const buildDir = path.join(root, 'build')
  const buildStat = lstat(buildDir)
  if (buildStat) {
    if (buildStat.isSymbolicLink()) out.set('build', { unread: 'link' })
    else if (!buildStat.isDirectory()) out.set('build', { unread: 'not-a-file' })
    else {
      for (const name of fs.readdirSync(buildDir).sort()) {
        const full = path.join(buildDir, name)
        const file = `build/${name}`
        if (file === SQLITE_FILE) continue
        if (file === BUILT_FILE) readOwned(full, file, MAX_BUILT_BYTES)
        else listOnly(full, file)
      }
    }
  }
  return out
}

/** Reads the almanac at `root`. The refusals cover the folder's layout and files that cannot be read as JSON. */
export function readAlmanac(root: string): { files: AlmanacFiles; refusals: Refusal[] } {
  const files: AlmanacFiles = { people: new Map(), clubs: new Map(), nations: new Map() }
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    return { files, refusals: [{ code: 'layout', file: '.', pointer: '', message: `${root} is not a folder` }] }
  }
  return readFiles(readFolder(root))
}

/** Validates the almanac in the folder `root`. With `build: false` it leaves build/almanac.json unchecked. */
export function validate(root: string, options: { build?: boolean } = {}): Report {
  return validateRead(readAlmanac(root), options)
}
