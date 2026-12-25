// Shared by the tests: a fresh copy of the fixture almanac, edits to its files, and a snapshot of every byte in a folder.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'valid')

const made: string[] = []
process.on('exit', () => {
  for (const dir of made) for (const d of [dir, `${dir}-outside.json`]) fs.rmSync(d, { recursive: true, force: true })
})

/** A copy of the fixture almanac in a new temporary folder, removed when the tests end; `build: false` leaves out build/. */
export function copyFixture(options: { build?: boolean } = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ofa-test-'))
  made.push(dir)
  fs.cpSync(FIXTURE, dir, { recursive: true })
  if (options.build === false) fs.rmSync(path.join(dir, 'build'), { recursive: true, force: true })
  return dir
}

export const readJson = (dir: string, file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))

/** Rewrites one JSON file of the almanac through `change`, which edits the parsed value in place or returns a new one. */
export function edit(dir: string, file: string, change: (doc: any) => any): void {
  const doc = readJson(dir, file)
  const result = change(doc)
  fs.writeFileSync(path.join(dir, file), `${JSON.stringify(result === undefined ? doc : result, null, 2)}\n`)
}

/** Every file under `dir` with its bytes and modification time, links included as links. */
export function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (rel: string) => {
    for (const name of fs.readdirSync(path.join(dir, rel))) {
      const file = path.join(rel, name)
      const stat = fs.lstatSync(path.join(dir, file))
      if (stat.isDirectory()) walk(file)
      else if (stat.isSymbolicLink()) out.set(file, `link to ${fs.readlinkSync(path.join(dir, file))}`)
      else out.set(file, `${stat.mtimeMs} ${fs.readFileSync(path.join(dir, file)).toString('base64')}`)
    }
  }
  walk('')
  return out
}

export const codesOf = (refusals: { code: string }[]) => [...new Set(refusals.map((r) => r.code))].sort()

/** The files under `dir` as a source in memory, by path: as strings, or as bytes. Links are left out. */
export function sourceOf(dir: string, bytes = false): Map<string, string | Uint8Array> {
  const out = new Map<string, string | Uint8Array>()
  const walk = (rel: string) => {
    for (const name of fs.readdirSync(path.join(dir, rel))) {
      const file = rel ? `${rel}/${name}` : name
      const full = path.join(dir, file)
      const stat = fs.lstatSync(full)
      if (stat.isDirectory()) walk(file)
      else if (stat.isFile()) out.set(file, bytes ? new Uint8Array(fs.readFileSync(full)) : fs.readFileSync(full, 'utf8'))
    }
  }
  walk('')
  return out
}
