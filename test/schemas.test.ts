// The schema files themselves: they parse, each $ref resolves, each x-code is a refusal code, and docs/format.md lists
// the same codes and countries.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { REFUSAL_CODES } from '../src/codes.ts'
import { SCHEMA_DIR } from '../src/disk.ts'
import { listOf, resolve } from '../src/schema.ts'
import { FORMAT_MINOR } from '../src/validate.ts'

const files = fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.schema.json')).sort()
const DOCS = path.join(SCHEMA_DIR, '..', 'docs')

function walk(value: unknown, visit: (node: Record<string, any>, file: string) => void, file: string) {
  if (Array.isArray(value)) value.forEach((v) => walk(v, visit, file))
  else if (value && typeof value === 'object') {
    visit(value as Record<string, any>, file)
    for (const v of Object.values(value)) walk(v, visit, file)
  }
}

test('the schema files are the six of the format, each with its $id under the repository', () => {
  assert.deepEqual(files, ['built.schema.json', 'club.schema.json', 'common.schema.json', 'manifest.schema.json', 'nation.schema.json', 'person.schema.json'])
  for (const f of files) {
    const schema = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, f), 'utf8'))
    assert.equal(schema.$schema, 'https://json-schema.org/draft/2020-12/schema')
    assert.equal(schema.$id, `https://raw.githubusercontent.com/football-reborn/open-football-almanac/main/schemas/${f}`)
  }
})

test('every $ref resolves and every x-code is a refusal code', () => {
  for (const f of files) {
    walk(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, f), 'utf8')), (node) => {
      if (typeof node.$ref === 'string') assert.ok(resolve({ file: f, schema: node }).schema, `${f}: ${node.$ref}`)
      if ('x-code' in node) assert.ok(node['x-code'] in REFUSAL_CODES, `${f}: x-code ${node['x-code']}`)
      if ('x-fallback' in node) assert.ok(Array.isArray(node.enum), `${f}: x-fallback beside no enum`)
    }, f)
  }
})

test('docs/format.md lists every refusal code and every country of the schema', () => {
  const doc = fs.readFileSync(path.join(DOCS, 'format.md'), 'utf8')
  for (const code of Object.keys(REFUSAL_CODES)) assert.ok(doc.includes(`| \`${code}\` |`), `format.md lacks the code ${code}`)
  const listed = [...doc.matchAll(/^\| `([A-Z]{3})` \|/gm)].map((m) => m[1]).sort()
  assert.deepEqual(listed, [...listOf('person', 'nationality')].sort())
})

test('every x-since is a minor version up to this one, and docs/format.md names it', () => {
  const doc = fs.readFileSync(path.join(DOCS, 'format.md'), 'utf8')
  assert.ok(doc.includes('x-since'), 'format.md lacks the keyword x-since')
  for (const f of files) {
    walk(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, f), 'utf8')), (node) => {
      if (!('x-since' in node)) return
      const m = /^1\.([0-9]+)$/.exec(String(node['x-since']))
      assert.ok(m, `${f}: x-since ${String(node['x-since'])} is not 1.<n>`)
      const n = Number(m[1])
      assert.ok(n >= 1 && n <= FORMAT_MINOR, `${f}: x-since ${String(node['x-since'])} is outside 1.1 to 1.${FORMAT_MINOR}`)
      assert.ok(doc.includes(String(node['x-since'])), `format.md lacks the version ${String(node['x-since'])}`)
    }, f)
  }
})

test('the format\'s lists are the game\'s: 60 sub-attributes in 6 categories, 16 positions, 25 formations', () => {
  const categories = listOf('person', 'player', 'attributes')
  assert.deepEqual(categories, ['technical', 'physical', 'mental', 'tactical', 'goalkeeping', 'intangibles'])
  assert.equal(categories.flatMap((c) => listOf('person', 'player', 'attributes', c)).length, 60)
  assert.equal(listOf('person', 'player', 'mainPosition').length, 16)
  assert.equal(listOf('person', 'coach', 'formation').length, 25)
})
