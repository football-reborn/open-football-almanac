// The canonical writer: every fixture file is already canonical, a round trip keeps the content, and the bytes depend on
// the content only.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { canonicalFiles } from '../src/build.ts'
import { byCodePoint, serialize } from '../src/canonical.ts'
import { readAlmanac } from '../src/disk.ts'
import { FIXTURE } from './helpers.ts'

const shuffle = (value: unknown, seed = { n: 3 }): unknown => {
  if (Array.isArray(value)) return value.map((v) => shuffle(v, seed))
  if (!value || typeof value !== 'object') return value
  const entries = Object.entries(value).map(([k, v]) => [k, shuffle(v, seed)] as const)
  entries.sort(() => ((seed.n = (seed.n * 7 + 5) % 11) % 3) - 1)
  return Object.fromEntries(entries)
}

test('every fixture file round-trips through the canonical writer byte for byte', () => {
  const { files } = readAlmanac(FIXTURE)
  for (const { file, text } of canonicalFiles(files)) {
    assert.equal(text, fs.readFileSync(path.join(FIXTURE, file), 'utf8'), file)
    assert.deepEqual(JSON.parse(text), JSON.parse(fs.readFileSync(path.join(FIXTURE, file), 'utf8')), file)
  }
})

test('the order of keys in the input does not change the bytes', () => {
  const person = JSON.parse(fs.readFileSync(path.join(FIXTURE, 'people/ivo-pellacane-1970.json'), 'utf8'))
  const shuffled = shuffle(person)
  assert.notDeepEqual(Object.keys(shuffled as object), Object.keys(person))
  assert.equal(serialize('person', shuffled), serialize('person', person))
})

test('keys follow the schema, then the rest in code point order; arrays keep their order', () => {
  const text = serialize('club', {
    extensions: { zeta: 1, Alpha: 2, 'é': 3, a: 4, '😀': 5, '￿': 6 },
    country: 'ENG',
    name: 'Example Town',
    trophies: [{ season: '2001', competition: 'B Cup' }, { season: '1999', competition: 'A Cup' }],
  })
  const doc = JSON.parse(text)
  assert.deepEqual(Object.keys(doc), ['name', 'country', 'trophies', 'extensions'])
  assert.deepEqual(Object.keys(doc.extensions), ['Alpha', 'a', 'zeta', 'é', '￿', '😀'])
  assert.deepEqual(doc.trophies.map((t: any) => t.competition), ['B Cup', 'A Cup'])
  assert.ok(text.includes('{ "competition": "B Cup", "season": "2001" }'))
  assert.ok(text.endsWith('}\n') && !text.endsWith('\n\n'))
})

test('code point order puts characters beyond U+FFFF after every other', () => {
  assert.ok(byCodePoint('￿', '😀') < 0)
  assert.ok(byCodePoint('😀', '￿') > 0)
  assert.ok(byCodePoint('a', 'ab') < 0)
  assert.equal(byCodePoint('same', 'same'), 0)
})

test('a line of plain values stays on one line up to 120 characters, and breaks beyond', () => {
  const short = serialize('person', { name: { known: 'Ada' } })
  assert.ok(short.includes('"name": { "known": "Ada" }'))
  const long = serialize('person', { name: { known: 'A'.repeat(60), full: 'B'.repeat(60) } })
  assert.ok(long.includes('"name": {\n    "known"'))
  for (const line of serialize('person', { name: { known: 'C'.repeat(110) } }).split('\n')) assert.ok(line.length <= 120 || !line.includes(', '))
})

test('strings are written as they are, with only the escapes JSON requires', () => {
  const text = serialize('manifest', { formatVersion: '1.0', kind: 'almanac', name: 'Ålmanach "Ñ" \\ ü\u0007', year: 2000 })
  assert.ok(text.includes('"Ålmanach \\"Ñ\\" \\\\ ü\\u0007"'))
  assert.equal(JSON.parse(text).name, 'Ålmanach "Ñ" \\ ü\u0007')
})
