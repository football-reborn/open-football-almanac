// The versioning rule: a 1.x reader reads any 1.y. In an almanac of a newer minor version an unknown field is skipped and
// an unknown list value reads as its fallback, each with a note; in its own minor version both are refused. Another major
// is refused whole, and `ofa migrate` brings an older one to 1.x through the chain of migrations, and moves the three
// fields of one application that the drafts of 1.0 held into its key under extensions. A field added by a minor version
// is refused (`unknown-field`) in an almanac that declares an older minor.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildCommand, formatCommand, migrate } from '../src/commands.ts'
import { validate } from '../src/disk.ts'
import { neededVersion } from '../src/validate.ts'
import { assignMainClubs, MAIN_CLUBS, setAreas } from './cases.ts'
import { codesOf, copyFixture, edit, readJson, snapshot } from './helpers.ts'

const KOFI = 'people/kofi-ambrell-1992.json'
const LAZLO = 'people/lazlo-tervenko-1948.json'
const additions = (dir: string) => {
  edit(dir, KOFI, (p) => {
    p.player.preferredNumber = 9
    p.player.foot = 'two-footed-left-leaning'
    p.appearance = { hairStyle: 'mohawk' }
  })
}

test('a 1.3 almanac with a new field and new list values passes with notes', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.3'))
  additions(dir)
  const { refusals, notes } = validate(dir, { build: false })
  assert.deepEqual(refusals, [])
  assert.deepEqual(notes.map((n) => n.pointer).sort(), ['/appearance/hairStyle', '/player/foot', '/player/preferredNumber'])
  assert.ok(notes.find((n) => n.pointer === '/player/foot')!.message.includes('read as: right'))
})

test('the same additions in a 1.1 almanac are refused', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.1'))
  additions(dir)
  assert.deepEqual(codesOf(validate(dir, { build: false }).refusals), ['enum', 'look', 'unknown-field'])
})

test('a 1.0 almanac without mentality passes with no note', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.0'))
  edit(dir, LAZLO, (p) => void delete p.coach.characteristics.mentality)
  const { refusals, notes } = validate(dir, { build: false })
  assert.deepEqual(refusals, [])
  assert.deepEqual(notes, [])
})

test('a 1.0 almanac with mentality is refused as unknown-field and names 1.1', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.0'))
  const { refusals } = validate(dir, { build: false })
  assert.deepEqual(codesOf(refusals), ['unknown-field'])
  assert.equal(refusals.length, 1)
  assert.equal(refusals[0].pointer, '/coach/characteristics/mentality')
  assert.ok(refusals[0].message.includes('1.1'))
})

test('in a 1.1 almanac mentality passes from 1 to 5 and bad values get the codes of its neighbours', () => {
  for (const value of [1, 5]) {
    const dir = copyFixture({ build: false })
    edit(dir, LAZLO, (p) => void (p.coach.characteristics.mentality = value))
    assert.deepEqual(validate(dir, { build: false }).refusals, [])
  }
  for (const [value, code] of [[0, 'coach'], [6, 'coach'], [2.5, 'type'], ['4', 'type']] as const) {
    const dir = copyFixture({ build: false })
    edit(dir, LAZLO, (p) => void (p.coach.characteristics.mentality = value))
    assert.deepEqual(codesOf(validate(dir, { build: false }).refusals), [code], String(value))
  }
})

test('an almanac of 1.2 may hold mentality', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.2'))
  const { refusals, notes } = validate(dir, { build: false })
  assert.deepEqual(refusals, [])
  assert.deepEqual(notes, [])
})

test('neededVersion is 1.0 without a field a minor added and 1.1 with mentality', () => {
  const without = copyFixture({ build: false })
  edit(without, LAZLO, (p) => void delete p.coach.characteristics.mentality)
  assert.equal(neededVersion(validate(without, { build: false }).files), '1.0')
  const withIt = copyFixture({ build: false })
  assert.equal(neededVersion(validate(withIt, { build: false }).files), '1.1')
})

test('a 1.1 almanac with areas, a club area or playable is refused as unknown-field and names 1.2', () => {
  const fields: [string, (dir: string) => void, string][] = [
    ['areas', (dir) => edit(dir, 'manifest.json', (m) => void (m.areas = [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }])), '/areas'],
    ['area', (dir) => edit(dir, 'clubs/greywater-town.json', (c) => void (c.area = 'north')), '/area'],
    ['playable', (dir) => edit(dir, 'clubs/greywater-town.json', (c) => void (c.playable = false)), '/playable'],
  ]
  for (const [what, add, pointer] of fields) {
    const dir = copyFixture({ build: false })
    edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.1'))
    add(dir)
    const { refusals } = validate(dir, { build: false })
    assert.deepEqual(codesOf(refusals), ['unknown-field'], what)
    assert.equal(refusals.length, 1, what)
    assert.equal(refusals[0].pointer, pointer, what)
    assert.ok(refusals[0].message.includes('1.2'), what)
  }
})

test('the rules on areas hold in a newer minor version, whatever it adds to an area', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => {
    m.formatVersion = '1.3'
    m.areas = [{ id: 'north', name: 'Northern League', colour: '#112233' }, { id: 'south', name: 'Southern League' }]
  })
  edit(dir, 'clubs/greywater-town.json', (c) => void (c.area = 'west'))
  const { refusals, notes } = validate(dir, { build: false })
  assert.deepEqual(notes.map((n) => n.pointer), ['/areas/0/colour'])
  assert.deepEqual(codesOf(refusals), ['area'])
  assert.equal(refusals.find((r) => r.file === 'clubs/greywater-town.json')!.message, "west is not one of the manifest's areas: north, south")
})

test('an unchanged 1.1 almanac passes with no note', () => {
  const dir = copyFixture()
  const { refusals, notes } = validate(dir)
  assert.deepEqual(refusals, [])
  assert.deepEqual(notes, [])
})

test('neededVersion is 1.2 with each of the three fields', () => {
  const fields: [string, (dir: string) => void][] = [
    ['areas', (dir) => edit(dir, 'manifest.json', (m) => void (m.areas = [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }]))],
    ['area', (dir) => edit(dir, 'clubs/greywater-town.json', (c) => void (c.area = 'north'))],
    ['playable', (dir) => edit(dir, 'clubs/greywater-town.json', (c) => void (c.playable = false))],
  ]
  for (const [what, add] of fields) {
    const dir = copyFixture({ build: false })
    edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.2'))
    add(dir)
    assert.equal(neededVersion(validate(dir, { build: false }).files), '1.2', what)
  }
})

test('migrate raises a 1.1 almanac to 1.2 when it holds a 1.2 field, writing only its manifest and build', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => {
    m.formatVersion = '1.1'
    m.areas = [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }]
  })
  const before = snapshot(dir)
  const result = migrate(dir)
  assert.deepEqual(result.refusals, [])
  assert.equal(result.from, '1.1')
  assert.equal(result.to, '1.2')
  assert.deepEqual(result.written.sort(), ['build/almanac.json', 'manifest.json'])
  assert.equal(readJson(dir, 'manifest.json').formatVersion, '1.2')
  assert.deepEqual(readJson(dir, 'build/almanac.json').manifest.areas, [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }])
  assert.deepEqual(validate(dir).refusals, [])
  const after = snapshot(dir)
  assert.deepEqual([...after.keys()].filter((file) => after.get(file) !== before.get(file)).sort(), ['build/almanac.json', 'manifest.json'])
  assert.deepEqual(migrate(dir).written, [])
  assert.deepEqual(snapshot(dir), after)
})

test('migrate on a 1.0 almanac writes nothing and leaves its version at 1.0', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.0'))
  edit(dir, LAZLO, (p) => void delete p.coach.characteristics.mentality)
  formatCommand(dir)
  const before = snapshot(dir)
  const result = migrate(dir)
  assert.deepEqual(result.refusals, [])
  assert.equal(result.from, '1.0')
  assert.equal(result.to, '1.0')
  assert.deepEqual(result.written, [])
  assert.deepEqual(snapshot(dir), before)
})

test('a list value with no fallback is refused even in a newer minor version', () => {
  const dir = copyFixture({ build: false })
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.4'))
  edit(dir, KOFI, (p) => void (p.player.attributes.physical.pace = 300))
  assert.deepEqual(codesOf(validate(dir, { build: false }).refusals), ['rating-range'])
})

test('another major version is refused whole, newer or older', () => {
  for (const version of ['2.0', '0.9']) {
    const dir = copyFixture()
    edit(dir, 'manifest.json', (m) => void (m.formatVersion = version))
    const { refusals } = validate(dir)
    assert.deepEqual(codesOf(refusals), ['format-version'])
    assert.equal(refusals.length, 1)
  }
})

test('migrate with an empty chain refuses an older major and writes nothing', () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '0.9'))
  const before = snapshot(dir)
  const result = migrate(dir)
  assert.deepEqual(codesOf(result.refusals), ['format-version'])
  assert.deepEqual(snapshot(dir), before)
})

test('migrate runs a chain of migrations and writes only the files that change', () => {
  const dir = copyFixture()
  // A made-up 0.x where a player's foot was called footedness.
  edit(dir, 'manifest.json', (m) => void (m.formatVersion = '0.9'))
  edit(dir, KOFI, (p) => {
    p.player.footedness = p.player.foot
    delete p.player.foot
  })
  const chain = {
    0: (files: any) => {
      files.manifest.formatVersion = '1.1'
      for (const person of files.people.values()) {
        if (person.player && 'footedness' in person.player) {
          person.player.foot = person.player.footedness
          delete person.player.footedness
        }
      }
      return files
    },
  }
  const result = migrate(dir, chain)
  assert.deepEqual(result.refusals, [])
  assert.equal(result.from, '0.9')
  assert.deepEqual(result.written.sort(), ['manifest.json', KOFI])
  assert.equal(readJson(dir, KOFI).player.foot, 'right')
  assert.deepEqual(validate(dir).refusals, [])
})

test('migrate moves the three fields of a 1.0 written before they left the format into extensions.footballReborn, and rebuilds', () => {
  const dir = copyFixture()
  edit(dir, 'people/dario-selvanotte-1979.json', (p) => void (p.dnaCode = 'DSV'))
  edit(dir, 'people/ivo-pellacane-1970.json', (p) => void (p.dnaCode = 'IVP'))
  edit(dir, 'clubs/sporting-valdenza-1921.json', (c) => Object.assign(c, { cloneName: 'Valdenza Lions', cloneShortName: 'VAL' }))
  edit(dir, 'clubs/brackwater-rovers-1889.json', (c) => void (c.cloneName = 'Rovers of the Marsh'))
  assert.deepEqual(codesOf(validate(dir).refusals), ['unknown-field'])
  const result = migrate(dir)
  assert.deepEqual(result.refusals, [])
  assert.deepEqual(result.moved, ['cloneName', 'cloneShortName', 'dnaCode'])
  assert.deepEqual(result.written.sort(), [
    'build/almanac.json', 'clubs/brackwater-rovers-1889.json', 'clubs/sporting-valdenza-1921.json', 'manifest.json',
    'people/dario-selvanotte-1979.json', 'people/ivo-pellacane-1970.json',
  ])
  assert.deepEqual(validate(dir).refusals, [])
  // Another application's key stays as it was beside the new one, and the file is in the canonical form.
  assert.deepEqual(readJson(dir, 'people/ivo-pellacane-1970.json').extensions, { 'fixture-tool': { confidence: 'high' }, footballReborn: { dnaCode: 'IVP' } })
  assert.deepEqual(readJson(dir, 'clubs/sporting-valdenza-1921.json').extensions, { footballReborn: { cloneName: 'Valdenza Lions', cloneShortName: 'VAL' } })
  assert.equal(readJson(dir, 'clubs/sporting-valdenza-1921.json').cloneName, undefined)
  assert.equal(formatCommand(dir).written.length, 0)
  assert.deepEqual(readJson(dir, 'manifest.json').buildExtensions, { 'fixture-tool': ['confidence', 'kitSource'], footballReborn: ['cloneName', 'cloneShortName', 'dnaCode'] })
  const built = readJson(dir, 'build/almanac.json')
  assert.deepEqual(built.extensions.footballReborn, {
    people: { dnaCode: { 'dario-selvanotte-1979': 'DSV', 'ivo-pellacane-1970': 'IVP' } },
    clubs: { cloneName: { 'brackwater-rovers-1889': 'Rovers of the Marsh', 'sporting-valdenza-1921': 'Valdenza Lions' }, cloneShortName: { 'sporting-valdenza-1921': 'VAL' } },
  })
  // A second run finds the folder moved and changes nothing.
  const before = snapshot(dir)
  assert.deepEqual([migrate(dir).written, migrate(dir).moved], [[], []])
  assert.deepEqual(snapshot(dir), before)
})

test('migrate leaves alone a folder whose game values are already under extensions, and adds nothing to its manifest', () => {
  const dir = copyFixture()
  edit(dir, 'people/kofi-ambrell-1992.json', (p) => void (p.extensions = { footballReborn: { dnaCode: 'KAM' } }))
  formatCommand(dir)
  buildCommand(dir)
  const before = snapshot(dir)
  assert.deepEqual([migrate(dir).written, migrate(dir).moved], [[], []])
  assert.deepEqual(snapshot(dir), before)
})

test('migrate on a current almanac writes nothing', () => {
  const dir = copyFixture()
  const before = snapshot(dir)
  assert.deepEqual(migrate(dir).written, [])
  assert.deepEqual(snapshot(dir), before)
})

test('migrate refuses a newer major and a chain that leads to a refused almanac', () => {
  const newer = copyFixture()
  edit(newer, 'manifest.json', (m) => void (m.formatVersion = '3.1'))
  assert.deepEqual(codesOf(migrate(newer).refusals), ['format-version'])

  const broken = copyFixture()
  edit(broken, 'manifest.json', (m) => void (m.formatVersion = '0.2'))
  const before = snapshot(broken)
  const result = migrate(broken, { 0: (files: any) => ((files.manifest.formatVersion = '1.1'), (files.manifest.kind = 'league'), files) })
  assert.deepEqual(codesOf(result.refusals), ['kind'])
  assert.deepEqual(snapshot(broken), before)
})

test('a main club kept out of the game needs no area when the others name one', () => {
  const dir = copyFixture({ build: false })
  setAreas(dir)
  assignMainClubs(dir, MAIN_CLUBS.filter((club) => club !== 'greywater-town'))
  assert.deepEqual(codesOf(validate(dir, { build: false }).refusals), ['area'])
  edit(dir, 'clubs/greywater-town.json', (c) => void (c.playable = false))
  assert.deepEqual(validate(dir, { build: false }).refusals, [])
})
