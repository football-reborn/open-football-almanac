// One broken almanac per refusal code: each case breaks the fixture in one way and expects that code and no other.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { REFUSAL_CODES } from '../src/codes.ts'
import { validate } from '../src/disk.ts'
import { CASES, KOFI, MORE_RULES } from './cases.ts'
import { codesOf, copyFixture, edit } from './helpers.ts'

test('the fixture almanac passes with no refusal and no note', () => {
  const dir = copyFixture()
  const report = validate(dir)
  assert.deepEqual(report.refusals, [])
  assert.deepEqual(report.notes, [])
})

test('every refusal code has a broken almanac that triggers it', () => {
  assert.deepEqual(Object.keys(CASES).sort(), Object.keys(REFUSAL_CODES).sort())
})

for (const [code, breakIt] of Object.entries(CASES)) {
  test(`a broken almanac is refused with ${code} and no other code`, () => {
    const dir = copyFixture()
    breakIt(dir)
    const { refusals } = validate(dir)
    assert.deepEqual(codesOf(refusals), [code], JSON.stringify(refusals, null, 2))
    for (const r of refusals) assert.ok(r.message.length > 0 && typeof r.file === 'string')
  })
}

test('refusals name the file and the place in it', () => {
  const dir = copyFixture()
  CASES['rating-range'](dir)
  const [r] = validate(dir).refusals
  assert.equal(r.file, KOFI)
  assert.equal(r.pointer, '/player/attributes/physical/pace')
})

test('more rules: dates after the almanac\'s year, ids and founding years, kit patterns, goalkeepers and teams', () => {
  for (const [code, breakIt] of MORE_RULES) {
    const dir = copyFixture()
    breakIt(dir)
    assert.deepEqual(codesOf(validate(dir).refusals), [code], `${code}: ${JSON.stringify(validate(dir).refusals)}`)
  }
})

test('a name that ends in a number keeps its year: the id ends in the year, after the number or before a clash suffix', () => {
  const dir = copyFixture()
  fs.renameSync(path.join(dir, KOFI), path.join(dir, 'people/kofi-ambrell-1880-1992.json'))
  fs.writeFileSync(path.join(dir, 'clubs/harbour-1880-1990.json'), `${JSON.stringify({ name: 'Harbour 1880', country: 'SCO', founded: '1990' })}\n`)
  fs.writeFileSync(path.join(dir, 'clubs/harbour-1880-1990-2.json'), `${JSON.stringify({ name: 'Harbour 1880', country: 'SCO', founded: '1990' })}\n`)
  assert.deepEqual(validate(dir, { build: false }).refusals, [])
  fs.writeFileSync(path.join(dir, 'clubs/harbour-1880-1991.json'), `${JSON.stringify({ name: 'Harbour 1880', country: 'SCO', founded: '1990' })}\n`)
  assert.deepEqual(codesOf(validate(dir, { build: false }).refusals), ['id'])
})

test('a main club without an area is refused by name when another main club has one', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => {
    m.formatVersion = '1.2'
    m.areas = [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }]
  })
  assert.deepEqual(validate(dir, { build: false }).refusals, [])
  edit(dir, 'clubs/fc-northolm-1904.json', (c) => void (c.area = 'north'))
  const { files, refusals } = validate(dir, { build: false })
  const main = new Set([...files.people.values()].map((p: any) => p.player?.mainClub).filter(Boolean))
  assert.ok(main.has('fc-northolm-1904') && main.size > 1)
  assert.deepEqual(refusals.map((r) => [r.code, r.file, r.pointer]), [...main].filter((id) => id !== 'fc-northolm-1904').sort().map((id) => ['area', `clubs/${id}.json`, '/area']))
  assert.ok(refusals[0].message.includes(`1 of the ${main.size} clubs that are a player's main club`))
})
