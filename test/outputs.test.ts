// The SQLite database and the size report of the fixture almanac.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { buildCommand, sqliteCommand } from '../src/commands.ts'
import { serialize } from '../src/canonical.ts'
import { readAlmanac } from '../src/disk.ts'
import { PER_CLUB, sizeLines, sizeReport } from '../src/sizes.ts'
import { FIXTURE, copyFixture, edit, readJson } from './helpers.ts'

test('sqlite writes one row per person, club, career row and attribute column', async () => {
  const dir = copyFixture()
  const result = await sqliteCommand(dir)
  assert.deepEqual(result.written, ['build/almanac.sqlite'])
  const db = new DatabaseSync(path.join(dir, 'build/almanac.sqlite'), { readOnly: true })
  const count = (table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  assert.equal(count('people'), 8)
  assert.equal(count('players'), 6)
  assert.equal(count('coaches'), 2)
  assert.equal(count('referees'), 1)
  assert.equal(count('clubs'), 4)
  assert.equal(count('career'), 11)
  assert.equal(count('spells'), 5)
  assert.equal(count('trophies'), 5)
  const ivo = db.prepare('SELECT role, main_position, ball_control, goalkeeping, reflexes FROM players WHERE person_id = ?').get('ivo-pellacane-1970') as any
  assert.equal(ivo.role, 'goalkeeper')
  assert.equal(ivo.goalkeeping, null)
  assert.ok(Number.isInteger(ivo.reflexes) && Number.isInteger(ivo.ball_control))
  const ext = db.prepare('SELECT extensions FROM clubs WHERE id = ?').get('brackwater-rovers-1889') as any
  assert.deepEqual(JSON.parse(ext.extensions), { 'fixture-tool': { kitSource: 'club archive' } })
  const columns = (db.prepare('PRAGMA table_info(coaches)').all() as { name: string }[]).map((c) => c.name)
  assert.ok(columns.includes('mentality'))
  const lazlo = db.prepare('SELECT mentality FROM coaches WHERE person_id = ?').get('lazlo-tervenko-1948') as any
  assert.equal(lazlo.mentality, 4)
  const dario = db.prepare('SELECT mentality FROM coaches WHERE person_id = ?').get('dario-selvanotte-1979') as any
  assert.equal(dario.mentality, null)
  db.close()
  assert.ok(!fs.readdirSync(path.join(dir, 'build')).some((f) => f.includes('.tmp-')))
})

test('the size report counts players per role and the people each world size needs', () => {
  const report = sizeReport(readAlmanac(FIXTURE).files)
  assert.deepEqual(report.players, { goalkeeper: 1, defender: 2, midfielder: 1, forward: 2 })
  // A defender of stature 99 and a forward of 118 are under 4 stars: the game does not draw them.
  assert.deepEqual(report.drawn, { goalkeeper: 1, defender: 1, midfielder: 1, forward: 1 })
  assert.equal(report.coaches, 2)
  assert.equal(report.clubs, 4)
  assert.deepEqual(PER_CLUB, { goalkeeper: 4.85, defender: 12.85, midfielder: 12.85, forward: 9.45 })
  assert.deepEqual(
    report.sizes.map((s) => [s.leagues, s.secondDivision, s.clubs, s.need.goalkeeper, s.need.defender, s.need.midfielder, s.need.forward, s.fillsAlone]),
    [
      [2, false, 40, 194, 514, 514, 378, false],
      [2, true, 80, 388, 1028, 1028, 756, false],
      [3, false, 60, 291, 771, 771, 567, false],
      [3, true, 120, 582, 1542, 1542, 1134, false],
      [4, false, 80, 388, 1028, 1028, 756, false],
      [4, true, 160, 776, 2056, 2056, 1512, false],
    ],
  )
  assert.match(sizeLines(report)[1], /^4 of its players have a stature of 4 stars or more \(128\)/)
  assert.match(sizeLines(report)[3], /no: the game generates 193 goalkeepers, 513 defenders, 513 midfielders, 377 forwards, 36 clubs/)
})

test('an almanac large enough fills a world alone, and the report refuses no almanac for its size', () => {
  const files = readAlmanac(FIXTURE).files
  const big = { ...files, people: new Map(files.people), clubs: new Map(files.clubs) }
  const roles = { goalkeeper: 194, defender: 514, midfielder: 514, forward: 378 }
  for (const [role, n] of Object.entries(roles)) for (let i = 0; i < n; i++) big.people.set(`${role}-${i}-1990`, { player: { role, stature: 128 } })
  for (let i = 0; i < 40; i++) big.clubs.set(`club-${i}`, {})
  const report = sizeReport(big)
  assert.deepEqual(report.sizes.map((s) => s.fillsAlone), [true, false, false, false, false, false])
  // The same almanac with its forwards at 127, under 4 stars, fills no world.
  for (let i = 0; i < roles.forward; i++) big.people.set(`forward-${i}-1990`, { player: { role: 'forward', stature: 127 } })
  assert.deepEqual(sizeReport(big).sizes.map((s) => s.fillsAlone), [false, false, false, false, false, false])
})

const NORTH = { id: 'north', name: 'Northern League' }
const SOUTH = { id: 'south', name: 'Southern League' }
const makeSizeAlmanac = (options: { areas?: { id: string; name: string }[]; clubAreas?: (string | undefined)[]; keptOut?: number[] }) => {
  const clubs = new Map<string, any>()
  const people = new Map<string, any>()
  ;(options.clubAreas ?? []).forEach((area, i) => {
    const id = `club-${i}`
    clubs.set(id, { ...(area ? { area } : {}), ...(options.keptOut?.includes(i) ? { playable: false } : {}) })
    people.set(`player-${i}-1990`, { player: { role: 'forward', stature: 128, mainClub: id } })
  })
  return {
    manifest: { formatVersion: '1.2', kind: 'almanac', name: 'Size Test', year: 2026, ...(options.areas ? { areas: options.areas } : {}) },
    people,
    clubs,
    nations: new Map(),
  }
}

test('areas with 20 main clubs each fill two leagues, 19 and 21 do not, and three leagues never fill', () => {
  const full = sizeReport(makeSizeAlmanac({
    areas: [NORTH, SOUTH],
    clubAreas: [...Array(20).fill('north'), ...Array(20).fill('south')],
  }))
  assert.deepEqual(full.areas, [
    { id: 'north', name: 'Northern League', clubs: 20 },
    { id: 'south', name: 'Southern League', clubs: 20 },
  ])
  assert.equal(full.clubs, 40)
  assert.equal(full.playableClubs, 40)
  const two = full.sizes.find((s) => s.leagues === 2 && !s.secondDivision)!
  assert.equal(two.fillsClubs, true)
  assert.equal(two.missingClubs, 0)
  assert.equal(two.missingLeagues, 0)
  const twoSecond = full.sizes.find((s) => s.leagues === 2 && s.secondDivision)!
  assert.equal(twoSecond.fillsClubs, false)
  assert.equal(twoSecond.clubs, 80)
  assert.equal(twoSecond.missingClubs, 46)
  const three = full.sizes.find((s) => s.leagues === 3 && !s.secondDivision)!
  assert.equal(three.fillsClubs, false)
  assert.equal(three.missingLeagues, 1)
  assert.equal(three.fillsAlone, false)
  const lines = sizeLines(full)
  assert.equal(lines[2], "Its players' main clubs by area: Northern League 20, Southern League 20.")
  assert.ok(lines.find((line) => line.startsWith('3 leagues '))!.includes('no: the almanac has 2 areas'))

  const uneven = sizeReport(makeSizeAlmanac({
    areas: [NORTH, SOUTH],
    clubAreas: [...Array(19).fill('north'), ...Array(21).fill('south')],
  }))
  const unevenTwo = uneven.sizes.find((s) => s.leagues === 2 && !s.secondDivision)!
  assert.equal(unevenTwo.fillsClubs, false)
  assert.equal(unevenTwo.missingClubs, 1)
  assert.equal(unevenTwo.missingLeagues, 0)
})

test('a second division wants 43 clubs of its area, the 3 that enter at a season\'s end included', () => {
  const size = (north: number, south: number, areas: boolean) => sizeReport(makeSizeAlmanac({
    ...(areas ? { areas: [NORTH, SOUTH] } : {}),
    clubAreas: [...Array(north).fill(areas ? 'north' : undefined), ...Array(south).fill(areas ? 'south' : undefined)],
  })).sizes.find((s) => s.leagues === 2 && s.secondDivision)!
  assert.equal(size(43, 43, true).fillsClubs, true)
  assert.equal(size(43, 42, true).missingClubs, 1)
  assert.equal(size(50, 40, true).missingClubs, 3)
  assert.equal(size(43, 43, false).fillsClubs, true)
  assert.equal(size(43, 42, false).missingClubs, 1)
})

test('a kept-out club stays in the almanac count and leaves every world, with or without areas', () => {
  const plain = sizeReport(makeSizeAlmanac({ clubAreas: [...Array(40).fill(undefined)] }))
  assert.equal(plain.sizes.find((s) => s.leagues === 2 && !s.secondDivision)!.fillsClubs, true)
  const plainOut = sizeReport(makeSizeAlmanac({ clubAreas: [...Array(40).fill(undefined)], keptOut: [0] }))
  assert.equal(plainOut.clubs, 40)
  assert.equal(plainOut.playableClubs, 39)
  const plainTwo = plainOut.sizes.find((s) => s.leagues === 2 && !s.secondDivision)!
  assert.equal(plainTwo.fillsClubs, false)
  assert.equal(plainTwo.missingClubs, 1)
  assert.ok(sizeLines(plainOut)[0].includes('and 40 clubs, 1 of them kept out of the game.'))

  const areas = [NORTH, SOUTH]
  const clubAreas = [...Array(20).fill('north'), ...Array(20).fill('south')]
  const withAreas = sizeReport(makeSizeAlmanac({ areas, clubAreas, keptOut: [0] }))
  assert.equal(withAreas.clubs, 40)
  assert.equal(withAreas.playableClubs, 39)
  assert.deepEqual(withAreas.areas, [
    { id: 'north', name: 'Northern League', clubs: 19 },
    { id: 'south', name: 'Southern League', clubs: 20 },
  ])
  const areaTwo = withAreas.sizes.find((s) => s.leagues === 2 && !s.secondDivision)!
  assert.equal(areaTwo.fillsClubs, false)
  assert.equal(areaTwo.missingClubs, 1)
  assert.ok(sizeLines(withAreas)[0].includes('and 40 clubs, 1 of them kept out of the game.'))
})

test('areas that no main club names are left out, as if the manifest had none', () => {
  const without = sizeReport(makeSizeAlmanac({ clubAreas: [...Array(40).fill(undefined)] }))
  const noneAssigned = sizeReport(makeSizeAlmanac({ areas: [NORTH, SOUTH], clubAreas: [...Array(40).fill(undefined)] }))
  assert.equal(noneAssigned.areas, undefined)
  assert.deepEqual(noneAssigned, without)
  assert.deepEqual(sizeLines(noneAssigned), sizeLines(without))
})

test('the canonical writer orders areas before buildExtensions and area and playable after country', () => {
  const manifest = JSON.parse(serialize('manifest', {
    buildExtensions: {},
    extensions: {},
    areas: [{ name: 'Northern League', id: 'north' }, { name: 'Southern League', id: 'south' }],
    language: 'en',
    year: 2000,
    name: 'Canonical Test',
    kind: 'almanac',
    formatVersion: '1.2',
  }))
  const keys = Object.keys(manifest)
  assert.ok(keys.indexOf('language') < keys.indexOf('areas'))
  assert.ok(keys.indexOf('areas') < keys.indexOf('buildExtensions'))
  assert.deepEqual(Object.keys(manifest.areas[0]), ['id', 'name'])
  const club = JSON.parse(serialize('club', { playable: false, founded: '1900', area: 'north', country: 'ENG', name: 'Club' }))
  assert.deepEqual(Object.keys(club), ['name', 'country', 'area', 'playable', 'founded'])
})

test('the built file and the database carry areas, area and playable', async () => {
  const dir = copyFixture()
  edit(dir, 'manifest.json', (m) => {
    m.formatVersion = '1.2'
    m.areas = [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }]
  })
  for (const club of ['brackwater-rovers-1889', 'fc-northolm-1904', 'greywater-town', 'sporting-valdenza-1921']) {
    edit(dir, `clubs/${club}.json`, (c) => {
      c.area = 'north'
      if (club === 'greywater-town') c.playable = false
    })
  }
  const builtResult = buildCommand(dir)
  assert.deepEqual(builtResult.refusals, [])
  assert.deepEqual(builtResult.written, ['build/almanac.json'])
  const built = readJson(dir, 'build/almanac.json')
  assert.deepEqual(built.manifest.areas, [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Southern League' }])
  assert.equal(built.clubs['greywater-town'].area, 'north')
  assert.equal(built.clubs['greywater-town'].playable, false)
  assert.equal(built.clubs['fc-northolm-1904'].playable, undefined)
  await sqliteCommand(dir)
  const db = new DatabaseSync(path.join(dir, 'build/almanac.sqlite'), { readOnly: true })
  const rows = db.prepare('SELECT id, area, playable FROM clubs ORDER BY id').all() as any[]
  db.close()
  assert.deepEqual(rows.map((r) => [r.id, r.area, r.playable]), [
    ['brackwater-rovers-1889', 'north', 1],
    ['fc-northolm-1904', 'north', 1],
    ['greywater-town', 'north', 0],
    ['sporting-valdenza-1921', 'north', 1],
  ])
})
