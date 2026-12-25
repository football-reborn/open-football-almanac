// `ofa sqlite`: the almanac as an SQLite database, made on request, for an author who wants to query it. One table per
// list of the format; extensions are kept as JSON text. The database is written to a temporary file and renamed, so a
// failed run leaves no half-written file.
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { AlmanacFiles } from './read.ts'
import { listOf } from './schema.ts'

type Doc = Record<string, any>
type Value = string | number | null
const snake = (name: string) => name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
const v = (x: unknown): Value => (x === undefined || x === null ? null : typeof x === 'boolean' ? (x ? 1 : 0) : typeof x === 'object' ? JSON.stringify(x) : (x as Value))

const CATEGORIES = listOf('person', 'player', 'categories')
const ATTRIBUTES = CATEGORIES.map((c) => [c, listOf('person', 'player', 'attributes', c)] as const)
const CHARACTERISTICS = listOf('person', 'coach', 'characteristics')

const TABLES: Record<string, string[]> = {
  manifest: ['key', 'value'],
  people: ['id', 'known_name', 'given_name', 'family_name', 'full_name', 'native_name', 'nickname', 'born', 'died', 'nationality', 'height', 'build', 'hair_style', 'hair_colour', 'beard_style', 'beard_colour', 'skin_tone', 'features', 'extensions'],
  person_nationalities: ['person_id', 'country', 'main'],
  players: ['person_id', 'role', 'main_position', 'foot', 'stature', 'prime_year', 'main_club', 'playing_style', 'career_summary', ...CATEGORIES, ...ATTRIBUTES.flatMap(([, names]) => names.map(snake))],
  player_positions: ['person_id', 'position', 'level'],
  career: ['person_id', 'row', 'season', 'club', 'club_name', 'apps', 'goals', 'conceded', 'loan', 'comeback'],
  national_team: ['person_id', 'row', 'team', 'team_name', 'squad', 'from_year', 'to_year', 'caps', 'goals', 'conceded'],
  honours: ['person_id', 'profile', 'team', 'competition', 'season'],
  awards: ['person_id', 'name', 'season'],
  coaches: ['person_id', 'stature', 'formation', ...CHARACTERISTICS.map(snake)],
  coach_formations: ['person_id', 'formation'],
  spells: ['person_id', 'row', 'team', 'team_name', 'from_year', 'to_year', 'caretaker'],
  referees: ['person_id'],
  clubs: ['id', 'name', 'full_name', 'short_name', 'country', 'area', 'playable', 'founded', 'primary_colour', 'secondary_colour', 'crest_partition', 'crest_charge', 'extensions'],
  club_former_names: ['club_id', 'name', 'from_year', 'to_year'],
  kits: ['club_id', 'era', 'from_year', 'to_year', 'kit', 'shirt', 'pattern', 'pattern_colour', 'trim', 'shorts', 'socks', 'description'],
  trophies: ['team', 'competition', 'season'],
  nations: ['code', 'extensions'],
  sources: ['holder', 'type', 'reference', 'note'],
}

/** Writes the almanac to an SQLite file at `out`, replacing any file there. */
export function writeSqlite(files: AlmanacFiles, out: string): void {
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const temp = `${out}.tmp-${process.pid}`
  fs.rmSync(temp, { force: true })
  const db = new DatabaseSync(temp)
  try {
    for (const [table, columns] of Object.entries(TABLES)) db.exec(`CREATE TABLE ${table} (${columns.map((c) => `"${c}"`).join(', ')})`)
    const insert = Object.fromEntries(
      Object.entries(TABLES).map(([table, columns]) => [table, db.prepare(`INSERT INTO ${table} VALUES (${columns.map(() => '?').join(', ')})`)]),
    )
    const put = (table: string, ...values: unknown[]) => insert[table].run(...values.map(v))
    db.exec('BEGIN')

    const m = files.manifest as Doc
    for (const [key, value] of Object.entries(m)) put('manifest', key, value)

    for (const [id, p] of files.people as Map<string, Doc>) {
      const n = p.name ?? {}, a = p.appearance ?? {}
      put('people', id, n.known, n.given, n.family, n.full, n.native, n.nickname, p.born, p.died, p.nationality, a.height, a.build, a.hairStyle, a.hairColour, a.beardStyle, a.beardColour, a.skinTone, a.features, p.extensions)
      put('person_nationalities', id, p.nationality, true)
      for (const c of p.otherNationalities ?? []) put('person_nationalities', id, c, false)
      for (const s of p.sources ?? []) put('sources', `people/${id}`, s.type, s.reference, s.note)
      if (p.player) {
        const pl = p.player
        const cats = CATEGORIES.map((c) => pl.categories?.[c])
        const attrs = ATTRIBUTES.flatMap(([c, names]) => names.map((name) => pl.attributes?.[c]?.[name]))
        put('players', id, pl.role, pl.mainPosition, pl.foot, pl.stature, pl.primeYear, pl.mainClub, pl.playingStyle, pl.careerSummary, ...cats, ...attrs)
        for (const o of pl.otherPositions ?? []) put('player_positions', id, o.position, o.level)
        ;(pl.career ?? []).forEach((r: Doc, i: number) => put('career', id, i, r.season, r.club, r.clubName, r.apps, r.goals, r.conceded, r.loan, r.comeback))
        ;(pl.nationalTeam ?? []).forEach((r: Doc, i: number) => put('national_team', id, i, r.team, r.teamName, r.squad, r.from, r.to, r.caps, r.goals, r.conceded))
        for (const h of pl.honours ?? []) put('honours', id, 'player', h.team, h.competition, h.season)
        for (const w of pl.awards ?? []) put('awards', id, w.name, w.season)
      }
      if (p.coach) {
        const c = p.coach
        put('coaches', id, c.stature, c.formation, ...CHARACTERISTICS.map((k) => c.characteristics?.[k]))
        for (const f of c.otherFormations ?? []) put('coach_formations', id, f)
        ;(c.spells ?? []).forEach((s: Doc, i: number) => put('spells', id, i, s.team, s.teamName, s.from, s.to, s.caretaker))
        for (const h of c.honours ?? []) put('honours', id, 'coach', h.team, h.competition, h.season)
      }
      if (p.referee) put('referees', id)
    }

    for (const [id, c] of files.clubs as Map<string, Doc>) {
      put('clubs', id, c.name, c.fullName, c.shortName, c.country, c.area, c.playable !== false, c.founded, c.colours?.primary, c.colours?.secondary, c.crest?.partition, c.crest?.charge, c.extensions)
      for (const f of c.formerNames ?? []) put('club_former_names', id, f.name, f.from, f.to)
      ;(c.kits ?? []).forEach((era: Doc, i: number) => {
        for (const which of ['home', 'away', 'third']) {
          const k = era[which]
          if (k) put('kits', id, i, era.from, era.to, which, k.shirt, k.pattern, k.patternColour, k.trim, k.shorts, k.socks, k.description)
        }
      })
      for (const t of c.trophies ?? []) put('trophies', id, t.competition, t.season)
      for (const s of c.sources ?? []) put('sources', `clubs/${id}`, s.type, s.reference, s.note)
    }

    for (const [code, n] of files.nations as Map<string, Doc>) {
      put('nations', code, n.extensions)
      for (const t of n.trophies ?? []) put('trophies', code, t.competition, t.season)
      for (const s of n.sources ?? []) put('sources', `nations/${code}`, s.type, s.reference, s.note)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.close()
    fs.rmSync(temp, { force: true })
    throw error
  }
  db.close()
  fs.renameSync(temp, out)
}
