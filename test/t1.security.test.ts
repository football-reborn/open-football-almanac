// T1: a crafted almanac is rejected with a named error and nothing is written. Each case runs every command that writes
// (build, sqlite, format where the files are JSON, migrate) on a broken almanac and checks that no byte in the folder
// changed and no file appeared.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { buildCommand, formatCommand, sqliteCommand } from '../src/commands.ts'
import { migrate } from '../src/migrate.ts'
import { codesOf, copyFixture, edit, snapshot } from './helpers.ts'

const KOFI = 'people/kofi-ambrell-1992.json'

const T1: [string, string, (dir: string) => void][] = [
  ['a wrong format version', 'format-version', (dir) => edit(dir, 'manifest.json', (m) => void (m.formatVersion = '9.0'))],
  ['a missing field', 'missing-field', (dir) => edit(dir, KOFI, (p) => void delete p.player.attributes.mental.flair)],
  ['an out-of-range rating', 'rating-range', (dir) => edit(dir, KOFI, (p) => void (p.player.stature = -1))],
  ['a dangling reference', 'dangling-ref', (dir) => edit(dir, KOFI, (p) => void (p.player.mainClub = 'nowhere-fc-1900'))],
  ['a field the format does not define', 'unknown-field', (dir) => edit(dir, KOFI, (p) => void (p.height = 180))],
  ['two people sharing a Wikidata item', 'duplicate-qid', (dir) => edit(dir, KOFI, (p) => void (p.sources = [{ type: 'wikidata', reference: 'Q900000000001' }]))],
  ['a file that is not JSON', 'not-json', (dir) => fs.writeFileSync(path.join(dir, KOFI), Buffer.from([0x7b, 0xff, 0xfe, 0x7d]))],
]

function assertNothingWritten(dir: string, run: () => void) {
  const before = snapshot(dir)
  run()
  assert.deepEqual(snapshot(dir), before)
}

for (const [what, code, breakIt] of T1) {
  for (const withBuild of [true, false]) {
    test(`T1: ${what} is refused with ${code}, and nothing is written (${withBuild ? 'with' : 'without'} a built file)`, async () => {
      const dir = copyFixture({ build: withBuild })
      breakIt(dir)
      const before = snapshot(dir)
      const built = buildCommand(dir)
      assert.ok(codesOf(built.refusals).includes(code), JSON.stringify(built.refusals))
      assert.deepEqual(built.written, [])
      const sqlite = await sqliteCommand(dir)
      assert.ok(codesOf(sqlite.refusals).includes(code))
      assert.deepEqual(migrate(dir).written, [])
      if (code === 'not-json') assert.deepEqual(formatCommand(dir).written, [])
      assert.deepEqual(snapshot(dir), before)
    })
  }
}

test('T1: a file name leaving its folder is never read: a link out of people/ is refused with layout', async () => {
  const dir = copyFixture()
  const outside = `${dir}-outside.json`
  fs.writeFileSync(outside, JSON.stringify({ name: { known: 'Outside' }, born: '1990', nationality: 'ENG', referee: {} }))
  fs.symlinkSync(outside, path.join(dir, 'people/outside-person-1990.json'))
  fs.symlinkSync('../../', path.join(dir, 'clubs/up-1900.json'))
  assertNothingWritten(dir, () => {
    const built = buildCommand(dir)
    assert.deepEqual(codesOf(built.refusals), ['layout'])
    assert.deepEqual(built.refusals.map((r) => r.file).sort(), ['clubs/up-1900.json', 'people/outside-person-1990.json'])
    assert.deepEqual(formatCommand(dir).written, [])
  })
  assert.ok(!JSON.stringify(buildCommand(dir)).includes('Outside'))
  fs.rmSync(outside)
})

test('T1: an id cannot climb out of its folder, because a file name that is no id is refused', () => {
  const dir = copyFixture()
  fs.writeFileSync(path.join(dir, 'people/..hidden-1990.json'), '{}')
  fs.writeFileSync(path.join(dir, 'people/Upper-Case-1990.json'), '{}')
  assertNothingWritten(dir, () => {
    const refusals = buildCommand(dir).refusals
    assert.deepEqual(refusals.filter((r) => r.code === 'layout').map((r) => r.file), ['people/..hidden-1990.json'])
    assert.deepEqual(refusals.filter((r) => r.code === 'id').map((r) => r.file), ['people/Upper-Case-1990.json'])
  })
})

test('T1: a manifest that is a link, and a build folder that is a file, are refused with layout', () => {
  const linked = copyFixture()
  fs.renameSync(path.join(linked, 'manifest.json'), path.join(linked, 'real-manifest.json'))
  fs.symlinkSync('real-manifest.json', path.join(linked, 'manifest.json'))
  assertNothingWritten(linked, () => assert.deepEqual(codesOf(buildCommand(linked).refusals), ['layout']))

  const flat = copyFixture({ build: false })
  fs.writeFileSync(path.join(flat, 'build'), 'not a folder')
  assertNothingWritten(flat, () => assert.deepEqual(codesOf(buildCommand(flat).refusals), ['layout']))
})
