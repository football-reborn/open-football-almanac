// The built file and its fingerprint: a mismatch is refused, a save that changes nothing writes nothing, and the way a
// file is laid out does not change the fingerprint.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { builtText, fingerprintOf } from '../src/build.ts'
import { buildCommand, formatCommand } from '../src/commands.ts'
import { readAlmanac, validate } from '../src/disk.ts'
import { FIXTURE, codesOf, copyFixture, edit, readJson, snapshot } from './helpers.ts'

test('the committed fixture build matches its files', () => {
  const { files } = readAlmanac(FIXTURE)
  assert.equal(fs.readFileSync(path.join(FIXTURE, 'build/almanac.json'), 'utf8'), builtText(files))
})

test('the built file holds every file by id, without extensions, and the fingerprint', () => {
  const built = readJson(FIXTURE, 'build/almanac.json')
  assert.equal(built.formatVersion, '1.1')
  assert.match(built.fingerprint, /^sha256:[0-9a-f]{64}$/)
  assert.equal(Object.keys(built.people).length, 8)
  assert.deepEqual(Object.keys(built.clubs), ['brackwater-rovers-1889', 'fc-northolm-1904', 'greywater-town', 'sporting-valdenza-1921'])
  assert.deepEqual(Object.keys(built.nations), ['ENG', 'POR'])
  assert.equal(built.manifest.extensions, undefined)
  assert.equal(built.clubs['brackwater-rovers-1889'].extensions, undefined)
  assert.equal(built.people['ivo-pellacane-1970'].extensions, undefined)
  assert.equal(built.people['ivo-pellacane-1970'].player.mainClub, 'brackwater-rovers-1889')
  // The fixture's manifest names two members of its tool's key, and the built file keeps those alone.
  assert.deepEqual(built.extensions, {
    'fixture-tool': { people: { confidence: { 'ivo-pellacane-1970': 'high' } }, clubs: { kitSource: { 'brackwater-rovers-1889': 'club archive' } } },
  })
})

test('the built file keeps the members of extensions the manifest names, by key, kind, member and id, and nothing else', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => {
    m.buildExtensions = { 'fixture-tool': ['kitSource', 'confidence', 'generatedBy'], 'other-tool': ['rank'] }
  })
  edit(dir, 'people/kofi-ambrell-1992.json', (p) => void (p.extensions = { 'fixture-tool': { confidence: 'low', note: 'left out' }, 'third-tool': { confidence: 'no' } }))
  assert.deepEqual(buildCommand(dir).written, ['build/almanac.json'])
  assert.deepEqual(validate(dir).refusals, [])
  const built = readJson(dir, 'build/almanac.json')
  assert.deepEqual(built.extensions, {
    'fixture-tool': {
      manifest: { generatedBy: 'hand' },
      people: { confidence: { 'ivo-pellacane-1970': 'high', 'kofi-ambrell-1992': 'low' } },
      clubs: { kitSource: { 'brackwater-rovers-1889': 'club archive' } },
    },
  })
  assert.deepEqual(Object.keys(built), ['formatVersion', 'fingerprint', 'manifest', 'people', 'clubs', 'nations', 'extensions'])
  assert.equal(built.people['kofi-ambrell-1992'].extensions, undefined)
  assert.deepEqual(built.manifest.buildExtensions, { 'fixture-tool': ['kitSource', 'confidence', 'generatedBy'], 'other-tool': ['rank'] })
  // A member the manifest does not name changes the fingerprint and nothing else in the built file.
  const before = fs.readFileSync(path.join(dir, 'build/almanac.json'), 'utf8')
  edit(dir, 'people/kofi-ambrell-1992.json', (p) => void (p.extensions['fixture-tool'].note = 'changed'))
  assert.deepEqual(buildCommand(dir).written, ['build/almanac.json'])
  const after = fs.readFileSync(path.join(dir, 'build/almanac.json'), 'utf8')
  assert.deepEqual(after.split('\n').filter((line, i) => line !== before.split('\n')[i]).map((l) => l.trim().split(':')[0]), ['"fingerprint"'])
})

test('a manifest that names no member found in any file adds nothing to the built file', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => void (m.buildExtensions = { 'absent-tool': ['x'] }))
  buildCommand(dir)
  assert.equal(readJson(dir, 'build/almanac.json').extensions, undefined)
})

test('a fingerprint mismatch is refused: a file changed after the build', () => {
  const dir = copyFixture()
  edit(dir, 'clubs/greywater-town.json', (c) => void (c.name = 'Greywater Town Athletic'))
  assert.deepEqual(codesOf(validate(dir).refusals), ['fingerprint'])
  assert.deepEqual(buildCommand(dir).written, ['build/almanac.json'])
  assert.deepEqual(validate(dir).refusals, [])
})

test('a built file on one line is accepted, and one cut short is refused', () => {
  const dir = copyFixture()
  const file = path.join(dir, 'build/almanac.json')
  const compact = JSON.stringify(readJson(dir, 'build/almanac.json'))
  fs.writeFileSync(file, compact)
  assert.deepEqual(validate(dir).refusals, [])
  fs.writeFileSync(file, compact.slice(0, -1))
  assert.deepEqual(codesOf(validate(dir).refusals), ['fingerprint'])
})

test('a fingerprint mismatch is refused: a built file edited by hand', () => {
  const dir = copyFixture()
  edit(dir, 'build/almanac.json', (b) => void (b.people['kofi-ambrell-1992'].player.stature = 250))
  assert.deepEqual(codesOf(validate(dir).refusals), ['fingerprint'])
})

test('a fingerprint mismatch is refused: an extension changed after the build, though the game never reads it', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => void (m.extensions['fixture-tool'].revision = 4))
  assert.deepEqual(codesOf(validate(dir).refusals), ['fingerprint'])
})

test('a save that changes nothing writes nothing: build and format leave every byte and time as they were', () => {
  const dir = copyFixture()
  const before = snapshot(dir)
  assert.deepEqual(buildCommand(dir).written, [])
  assert.deepEqual(formatCommand(dir).written, [])
  assert.deepEqual(snapshot(dir), before)
})

test('the layout of a file does not change the fingerprint', () => {
  const dir = copyFixture()
  const before = fingerprintOf(readAlmanac(dir).files)
  const file = path.join(dir, 'people/kofi-ambrell-1992.json')
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'))
  const reversed = Object.fromEntries(Object.entries(doc).reverse())
  fs.writeFileSync(file, JSON.stringify(reversed))
  assert.equal(fingerprintOf(readAlmanac(dir).files), before)
  assert.deepEqual(validate(dir).refusals, [])
  assert.deepEqual(formatCommand(dir).written, ['people/kofi-ambrell-1992.json'])
  assert.equal(fs.readFileSync(file, 'utf8'), fs.readFileSync(path.join(FIXTURE, 'people/kofi-ambrell-1992.json'), 'utf8'))
})

test('build writes build/almanac.json into an almanac that has none, and a second build writes nothing', () => {
  const dir = copyFixture({ build: false })
  assert.deepEqual(codesOf(validate(dir).refusals), ['build-missing'])
  assert.deepEqual(buildCommand(dir).written, ['build/almanac.json'])
  assert.deepEqual(buildCommand(dir).written, [])
  assert.equal(fs.readFileSync(path.join(dir, 'build/almanac.json'), 'utf8'), fs.readFileSync(path.join(FIXTURE, 'build/almanac.json'), 'utf8'))
})
