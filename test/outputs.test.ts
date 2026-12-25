// The SQLite database and the size report of the fixture almanac.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { sqliteCommand } from '../src/commands.ts'
import { readAlmanac } from '../src/disk.ts'
import { PER_CLUB, sizeLines, sizeReport } from '../src/sizes.ts'
import { FIXTURE, copyFixture } from './helpers.ts'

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
