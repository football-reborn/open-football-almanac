// The browser entry: its import graph stays free of Node, and its in-memory commands agree with the folder commands.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildAlmanac, builtText, formatAlmanac, validateAlmanac } from '../src/browser.ts'
import { readAlmanac, validate } from '../src/disk.ts'
import { sha256 } from '../src/sha256.ts'
import { CASES, MORE_RULES } from './cases.ts'
import { FIXTURE, codesOf, copyFixture, sourceOf } from './helpers.ts'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'src')

const stripComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

test('the browser entry imports only relative files and uses no Node globals', () => {
  const seen = new Set<string>()
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    if (file.endsWith('.json')) return
    const code = stripComments(fs.readFileSync(file, 'utf8'))
    assert.ok(!/\bimport\s*\(/.test(code), `${file} uses a dynamic import`)
    assert.ok(!/\brequire\s*\(/.test(code), `${file} uses require`)
    assert.ok(!/\bBuffer\b/.test(code), `${file} uses Buffer`)
    assert.ok(!/\bprocess\./.test(code), `${file} uses process`)
    const specifiers = [
      ...[...code.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g)].map((m) => m[1]),
      ...[...code.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]),
    ]
    for (const specifier of specifiers) {
      assert.ok(!specifier.startsWith('node:'), `${file} imports ${specifier}`)
      assert.ok(specifier.startsWith('.'), `${file} imports the bare specifier ${specifier}`)
      const target = path.resolve(path.dirname(file), specifier)
      assert.ok(fs.existsSync(target), `${file} imports missing ${specifier}`)
      visit(target)
    }
  }
  visit(path.join(SRC, 'browser.ts'))
})

test('the fixture gives the same result in memory as on disk', () => {
  const disk = validate(FIXTURE)
  for (const bytes of [false, true]) {
    const report = validateAlmanac(sourceOf(FIXTURE, bytes))
    assert.deepEqual(report.refusals, disk.refusals)
    assert.deepEqual(report.notes, disk.notes)
    assert.deepEqual(report.files, disk.files)
  }
  assert.equal(builtText(readAlmanac(FIXTURE).files), fs.readFileSync(path.join(FIXTURE, 'build/almanac.json'), 'utf8'))
  assert.equal(buildAlmanac(sourceOf(FIXTURE)).text, fs.readFileSync(path.join(FIXTURE, 'build/almanac.json'), 'utf8'))

  const formatted = formatAlmanac(sourceOf(FIXTURE))
  assert.deepEqual(formatted.refusals, [])
  for (const { file, text } of formatted.files) assert.equal(text, fs.readFileSync(path.join(FIXTURE, file), 'utf8'), file)
  assert.equal(formatted.files.length, 15)
})

test('every refusal case gives the same refusals and notes from strings and bytes', () => {
  const cases: [string, (dir: string) => void][] = [...Object.entries(CASES), ...MORE_RULES]
  for (const [what, breakIt] of cases) {
    const dir = copyFixture()
    breakIt(dir)
    const disk = validate(dir)
    for (const bytes of [false, true]) {
      const report = validateAlmanac(sourceOf(dir, bytes))
      assert.deepEqual(report.refusals, disk.refusals, `${what} (${bytes ? 'bytes' : 'strings'})`)
      assert.deepEqual(report.notes, disk.notes, `${what} (${bytes ? 'bytes' : 'strings'})`)
    }
  }
})

test('source-only layouts: folders in a file\'s place, deeper paths, skipped folder entries, ignored files and build strays', () => {

  // people as a file
  {
    const dir = copyFixture()
    fs.rmSync(path.join(dir, 'people'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'people'), 'not a folder')
    const source = sourceOf(FIXTURE)
    source.delete('people')
    for (const key of [...source.keys()]) if (key.startsWith('people/')) source.delete(key)
    source.set('people', 'not a folder')
    const disk = validate(dir)
    assert.deepEqual(validateAlmanac(source).refusals, disk.refusals)
    assert.deepEqual(validateAlmanac(source).notes, disk.notes)
  }

  // people/sub/x.json and people/x/
  {
    const dir = copyFixture()
    fs.mkdirSync(path.join(dir, 'people/sub'))
    fs.writeFileSync(path.join(dir, 'people/sub/x.json'), '{}')
    const source = sourceOf(FIXTURE)
    source.set('people/sub/x.json', '{}')
    const disk = validate(dir)
    assert.deepEqual(validateAlmanac(source).refusals, disk.refusals)
    assert.deepEqual(validateAlmanac(source).notes, disk.notes)

    const deeper = sourceOf(FIXTURE)
    deeper.set('people/sub/x.json', '{}')
    deeper.set('people/sub/y.json', '{}')
    assert.equal(validateAlmanac(deeper).refusals.filter((r) => r.file === 'people/sub').length, 1)
  }

  // people/ is skipped
  {
    const source = sourceOf(FIXTURE)
    source.set('people/', '')
    assert.deepEqual(validateAlmanac(source).refusals, validate(FIXTURE).refusals)
    assert.deepEqual(validateAlmanac(source).notes, validate(FIXTURE).notes)
  }

  // a README is ignored
  {
    const dir = copyFixture()
    fs.writeFileSync(path.join(dir, 'README.md'), '# notes\n')
    const source = sourceOf(FIXTURE)
    source.set('README.md', '# notes\n')
    assert.deepEqual(validateAlmanac(source).refusals, validate(dir).refusals)
    assert.deepEqual(validateAlmanac(source).notes, validate(dir).notes)
  }

  // build/other.json is refused
  {
    const dir = copyFixture()
    fs.writeFileSync(path.join(dir, 'build/other.json'), '{}')
    const source = sourceOf(FIXTURE)
    source.set('build/other.json', '{}')
    assert.deepEqual(validateAlmanac(source).refusals, validate(dir).refusals)
    assert.deepEqual(validateAlmanac(source).notes, validate(dir).notes)
    assert.deepEqual(codesOf(validateAlmanac(source).refusals), ['layout'])
  }
})

test('a leading BOM is dropped in an almanac file and kept in the built file', () => {
  const dir = copyFixture()
  const file = path.join(dir, 'people/kofi-ambrell-1992.json')
  const bytes = fs.readFileSync(file)
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]))
  assert.deepEqual(validate(dir).refusals, [])
  assert.deepEqual(validateAlmanac(sourceOf(dir)).refusals, [])
  assert.deepEqual(validateAlmanac(sourceOf(dir, true)).refusals, [])

  const built = path.join(dir, 'build/almanac.json')
  fs.writeFileSync(built, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(built)]))
  const disk = validate(dir)
  assert.deepEqual(codesOf(disk.refusals), ['fingerprint'])
  assert.deepEqual(validateAlmanac(sourceOf(dir)).refusals, disk.refusals)
  assert.deepEqual(validateAlmanac(sourceOf(dir, true)).refusals, disk.refusals)
})

test('invalid UTF-8 bytes are refused the same way in memory', () => {
  const dir = copyFixture()
  fs.writeFileSync(path.join(dir, 'people/kofi-ambrell-1992.json'), Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))
  const source = sourceOf(dir, true)
  const disk = validate(dir)
  assert.deepEqual(codesOf(disk.refusals), ['not-json'])
  assert.deepEqual(validateAlmanac(source).refusals, disk.refusals)
  assert.deepEqual(validateAlmanac(source).notes, disk.notes)
})

test('a string over 1 MiB in UTF-8 is refused with its byte count, even with multibyte characters', () => {
  const dir = copyFixture()
  const text = `{"name":{"known":"${'é'.repeat(600 * 1024)}"}}`
  const file = 'people/ada-large-1990.json'
  fs.writeFileSync(path.join(dir, file), text)
  const source = sourceOf(dir)
  const disk = validate(dir)
  const memory = validateAlmanac(source)
  assert.deepEqual(memory.refusals, disk.refusals)
  assert.equal(memory.refusals[0].code, 'too-large')
  assert.ok(memory.refusals[0].message.includes(`${Buffer.byteLength(text, 'utf8')} bytes`))
  const byteSource = new Map(source)
  byteSource.set(file, new TextEncoder().encode(text))
  assert.deepEqual(validateAlmanac(byteSource).refusals, disk.refusals)
})

test('sha256 matches node:crypto on empty, short, non-ASCII and large strings', () => {
  const expected = (text: string) => crypto.createHash('sha256').update(text, 'utf8').digest('hex')
  for (const text of ['', 'abc', 'Ålmanach Ñ ü 😀 你好 \u0000', 'The quick brown fox jumps over the lazy dog']) {
    assert.equal(sha256(text), expected(text), JSON.stringify(text))
  }
  for (let n = 0; n <= 200; n++) {
    const text = 'abcdefghij'.repeat(Math.ceil(n / 10)).slice(0, n)
    assert.equal(sha256(text), expected(text), String(n))
  }
  const large = 'Open Football Almanac '.repeat(150000)
  assert.equal(sha256(large), expected(large))
})

test('package.json exports ./browser at src/browser.ts', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(pkg.exports['./browser'], './src/browser.ts')
  assert.ok(fs.existsSync(path.join(ROOT, pkg.exports['./browser'])))
})
