// The one canonical writer. Every tool that writes an almanac file writes it through here, so the same content always
// gives the same bytes and a save that changes nothing writes nothing.
//
// The canonical form:
// - keys in the order the schema lists them; keys the schema does not list (inside `extensions`, the maps of the built
//   file, or fields of a newer minor version) after them, in code point order;
// - two spaces of indent and a final newline; an object or a list whose members are all plain values goes on one line
//   when that line fits in 120 characters;
// - arrays keep their order, strings are written as they are, with no escape beyond what JSON requires.
import fs from 'node:fs'
import path from 'node:path'
import { child, keyOrder, rootOf, type FileKind, type Node } from './schema.ts'

const LINE = 120

/** Code point order: the order of the strings' Unicode code points, not of their UTF-16 units. */
export function byCodePoint(a: string, b: string): number {
  const x = [...a], y = [...b]
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!
    if (d) return d
  }
  return x.length - y.length
}

const isPlain = (v: unknown) => v === null || typeof v !== 'object' || (Array.isArray(v) ? v.length === 0 : Object.keys(v as object).length === 0)

function orderedKeys(value: Record<string, unknown>, node: Node | null): string[] {
  const known = node ? keyOrder(node).filter((k) => k in value) : []
  const rest = Object.keys(value).filter((k) => !known.includes(k)).sort(byCodePoint)
  return [...known, ...rest]
}

function emit(value: unknown, node: Node | null, indent: string, prefixLength: number): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`cannot write the number ${value}`)
    if (value === undefined) throw new Error('cannot write undefined')
    return JSON.stringify(value)
  }
  const inner = `${indent}  `
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    const items = value.map((item, i) => emit(item, node ? child(node, i) : null, inner, inner.length))
    if (value.every(isPlain)) {
      const line = `[${items.join(', ')}]`
      if (prefixLength + line.length <= LINE) return line
    }
    return `[\n${items.map((item) => inner + item).join(',\n')}\n${indent}]`
  }
  const obj = value as Record<string, unknown>
  const keys = orderedKeys(obj, node)
  if (keys.length === 0) return '{}'
  const members = keys.map((key) => {
    const head = `${JSON.stringify(key)}: `
    return head + emit(obj[key], node ? child(node, key) : null, inner, inner.length + head.length)
  })
  if (keys.every((k) => isPlain(obj[k]))) {
    const line = `{ ${members.join(', ')} }`
    if (prefixLength + line.length <= LINE) return line
  }
  return `{\n${members.map((m) => inner + m).join(',\n')}\n${indent}}`
}

/** The canonical text of a file of the given kind. */
export function serialize(kind: FileKind, value: unknown): string {
  return `${emit(value, rootOf(kind), '', 0)}\n`
}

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
