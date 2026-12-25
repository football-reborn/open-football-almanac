// One broken almanac per refusal code: each case breaks the fixture in one way and expects that code and no other.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { REFUSAL_CODES, type RefusalCode } from '../src/codes.ts'
import { validate } from '../src/validate.ts'
import { codesOf, copyFixture, edit } from './helpers.ts'

const KOFI = 'people/kofi-ambrell-1992.json'
const IVO = 'people/ivo-pellacane-1970.json'
const TOBIAH = 'people/tobiah-quillane-1985.json'

const CASES: Record<RefusalCode, (dir: string) => void> = {
  'not-json': (dir) => fs.writeFileSync(path.join(dir, KOFI), '{ "name": '),
  'too-large': (dir) => fs.writeFileSync(path.join(dir, 'people/ada-large-1990.json'), `{"name":{"known":"A"}${' '.repeat(1024 * 1024)}}`),
  layout: (dir) => fs.writeFileSync(path.join(dir, 'people/notes.txt'), 'to do'),
  id: (dir) => fs.renameSync(path.join(dir, KOFI), path.join(dir, 'people/kofi-ambrell-1993.json')),
  'format-version': (dir) => edit(dir, 'manifest.json', (m) => void (m.formatVersion = '2.0')),
  kind: (dir) => edit(dir, 'manifest.json', (m) => void (m.kind = 'league')),
  'missing-field': (dir) => edit(dir, KOFI, (p) => void delete p.nationality),
  'unknown-field': (dir) => edit(dir, KOFI, (p) => void (p.height = 180)),
  type: (dir) => edit(dir, IVO, (p) => void (p.player.career[0].apps = 'many')),
  enum: (dir) => edit(dir, KOFI, (p) => void (p.player.foot = 'right-ish')),
  'rating-range': (dir) => edit(dir, KOFI, (p) => void (p.player.attributes.physical.pace = 256)),
  country: (dir) => edit(dir, KOFI, (p) => void (p.nationality = 'XYZ')),
  date: (dir) => edit(dir, 'people/ansel-morrowby-1931.json', (p) => void (p.died = '1920')),
  season: (dir) => edit(dir, IVO, (p) => void (p.player.career[1].season = '1990/92')),
  colour: (dir) => edit(dir, 'clubs/fc-northolm-1904.json', (c) => void (c.colours.primary = '#DC3A2C')),
  position: (dir) => edit(dir, 'people/ivo-pellacane-1970-2.json', (p) => void p.player.otherPositions.push({ position: 'CDF', level: 4 })),
  look: (dir) => edit(dir, TOBIAH, (p) => void (p.appearance.beardColour = 'red')),
  kit: (dir) => edit(dir, 'clubs/brackwater-rovers-1889.json', (c) => void (c.kits[0].to = 1970)),
  coach: (dir) => edit(dir, 'people/lazlo-tervenko-1948.json', (p) => void p.coach.otherFormations.push('4-2-4')),
  source: (dir) => edit(dir, TOBIAH, (p) => void (p.sources[0].reference = 'Q0123')),
  'duplicate-qid': (dir) => edit(dir, KOFI, (p) => void (p.sources = [{ type: 'wikidata', reference: 'Q900000000001' }])),
  'dangling-ref': (dir) => edit(dir, KOFI, (p) => void (p.player.mainClub = 'harbour-athletic')),
  honour: (dir) => edit(dir, IVO, (p) => void (p.player.honours[0].season = '1997/98')),
  duplicate: (dir) => edit(dir, TOBIAH, (p) => void p.otherNationalities.push('ENG')),
  profile: (dir) => edit(dir, 'people/mirela-vantoor-1975.json', (p) => void delete p.referee),
  'prime-year': (dir) => edit(dir, KOFI, (p) => void (p.player.primeYear = 2060)),
  'too-long': (dir) => edit(dir, 'manifest.json', (m) => void (m.name = 'x'.repeat(121))),
  'one-of': (dir) => edit(dir, IVO, (p) => void (p.player.career[0].club = 'greywater-town')),
  'build-missing': (dir) => fs.rmSync(path.join(dir, 'build/almanac.json')),
  fingerprint: (dir) => edit(dir, KOFI, (p) => void (p.player.stature = 119)),
}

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
  const cases: [string, (dir: string) => void][] = [
    ['date', (dir) => edit(dir, IVO, (p) => void p.player.career.push({ season: '2027/28', clubName: 'Harbour Athletic' }))],
    ['date', (dir) => edit(dir, 'people/lazlo-tervenko-1948.json', (p) => void (p.coach.spells[0].to = 1979))],
    ['date', (dir) => edit(dir, KOFI, (p) => void (p.born = '1992-02-30'))],
    ['id', (dir) => edit(dir, 'clubs/greywater-town.json', (c) => void (c.founded = '1890'))],
    ['kit', (dir) => edit(dir, 'clubs/fc-northolm-1904.json', (c) => void (c.kits[0].home.pattern = 'stripes'))],
    ['position', (dir) => edit(dir, KOFI, (p) => void (p.player.mainPosition = 'GK'))],
    ['dangling-ref', (dir) => edit(dir, 'people/lazlo-tervenko-1948.json', (p) => void (p.coach.honours[0].team = 'ITA'))],
    ['country', (dir) => edit(dir, 'people/lazlo-tervenko-1948.json', (p) => void (p.coach.spells[1].team = 'XYZ'))],
    ['one-of', (dir) => edit(dir, TOBIAH, (p) => void delete p.player.nationalTeam[0].teamName)],
    ['source', (dir) => edit(dir, KOFI, (p) => void (p.sources = [{ type: 'wikipedia', reference: 'https://example.org/wiki/Kofi' }]))],
    ['source', (dir) => edit(dir, TOBIAH, (p) => void p.sources.push({ type: 'wikidata', reference: 'Q900000000002' }))],
    ['duplicate', (dir) => edit(dir, 'clubs/sporting-valdenza-1921.json', (c) => void c.trophies.push({ competition: 'Atlantic League', season: '2003/04' }))],
    ['missing-field', (dir) => edit(dir, KOFI, (p) => void (p.name.known = ''))],
  ]
  for (const [code, breakIt] of cases) {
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
