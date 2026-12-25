// The broken almanac cases shared by the folder tests and the in-memory tests: each breaks the fixture in one way.
import fs from 'node:fs'
import path from 'node:path'
import type { RefusalCode } from '../src/codes.ts'
import { edit } from './helpers.ts'

export const KOFI = 'people/kofi-ambrell-1992.json'
export const IVO = 'people/ivo-pellacane-1970.json'
export const TOBIAH = 'people/tobiah-quillane-1985.json'

const AREAS = [
  { id: 'north', name: 'Northern League' },
  { id: 'south', name: 'Southern League' },
]
const MAIN_CLUBS = ['brackwater-rovers-1889', 'fc-northolm-1904', 'greywater-town', 'sporting-valdenza-1921']
const setAreas = (dir: string, areas = AREAS) =>
  edit(dir, 'manifest.json', (m) => {
    m.formatVersion = '1.2'
    m.areas = areas.map((area) => ({ ...area }))
  })
const setArea = (dir: string, club: string, area: string) => edit(dir, `clubs/${club}.json`, (c) => void (c.area = area))
const assignMainClubs = (dir: string, clubs = MAIN_CLUBS, area = 'north') => {
  for (const club of clubs) setArea(dir, club, area)
}

export const CASES: Record<RefusalCode, (dir: string) => void> = {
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
  area: (dir) => setAreas(dir, [{ id: 'north', name: 'Northern League' }, { id: 'north', name: 'Southern League' }]),
  fingerprint: (dir) => edit(dir, KOFI, (p) => void (p.player.stature = 119)),
}

export const MORE_RULES: [string, (dir: string) => void][] = [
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
  ['unknown-field', (dir) => edit(dir, KOFI, (p) => void (p.constructor = 'x'))],
  ['area', (dir) => {
    setAreas(dir)
    assignMainClubs(dir)
    setArea(dir, 'greywater-town', 'west')
  }],
  ['area', (dir) => {
    edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.2'))
    setArea(dir, 'greywater-town', 'north')
  }],
  ['area', (dir) => {
    setAreas(dir)
    assignMainClubs(dir, MAIN_CLUBS.filter((club) => club !== 'greywater-town'))
  }],
  ['area', (dir) => {
    setAreas(dir)
    assignMainClubs(dir, MAIN_CLUBS.filter((club) => club !== 'greywater-town'))
    edit(dir, 'clubs/greywater-town.json', (c) => void (c.playable = false))
  }],
  ['area', (dir) => setAreas(dir, [{ id: 'north', name: 'Northern League' }])],
  ['too-long', (dir) => setAreas(dir, [
    ...AREAS,
    { id: 'west', name: 'Western League' },
    { id: 'east', name: 'Eastern League' },
    { id: 'central', name: 'Central League' },
  ])],
  ['area', (dir) => setAreas(dir, [{ id: 'north', name: 'Northern League' }, { id: 'north', name: 'Southern League' }])],
  ['area', (dir) => setAreas(dir, [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'Northern League' }])],
  ['type', (dir) => {
    edit(dir, 'manifest.json', (m) => void (m.formatVersion = '1.2'))
    edit(dir, 'clubs/greywater-town.json', (c) => void (c.playable = 'no'))
  }],
  ['too-long', (dir) => setAreas(dir, [{ id: 'north', name: 'Northern League' }, { id: 'south', name: 'x'.repeat(41) }])],
]
