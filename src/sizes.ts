// The size report: the players an almanac holds per role, and the worlds of Football Reborn it fills with no generated
// player or club. A world has 2, 3 or 4 leagues of 20 clubs, each with or without a second division of 20 more. The report
// refuses nothing: the game generates what a small almanac lacks.
//
// The arithmetic, per club of the world, follows the game's rules: the starting pool holds 1.2 players per place of the
// squad quota of 3 goalkeepers, 8 defenders, 8 midfielders and 6 forwards (WM-12); each season a club's academy takes 2
// youngsters, on average 0.25 goalkeepers, 0.65 defenders, 0.65 midfielders and 0.45 forwards (WM-37); an academy holds
// the youngsters of 2 seasons (WM-39); a person whose clone retires comes back after 3 seasons (WM-40). Each person has at
// most one living clone, so a world keeps busy the pool, 2 seasons of intake in the academies and 3 seasons of intake
// cooling down: 40 people per club. The game draws its pool, its academies and its emergency signings only from players of
// a stature of 4 stars or more, 128 and up (WM-14); a player below enters a world only as one of his club's ex-players at
// New Career (WM-144), so the report counts him and leaves him out of what a world needs.
import type { AlmanacFiles } from './read.ts'

export const ROLES = ['goalkeeper', 'defender', 'midfielder', 'forward'] as const
export type Role = (typeof ROLES)[number]

const QUOTA: Record<Role, number> = { goalkeeper: 3, defender: 8, midfielder: 8, forward: 6 }
const INTAKE_PER_CLUB: Record<Role, number> = { goalkeeper: 0.25, defender: 0.65, midfielder: 0.65, forward: 0.45 }
export const POOL_SURPLUS = 1.2
export const ACADEMY_SEASONS = 2
export const COOLDOWN_SEASONS = 3
export const LEAGUE_CLUBS = 20
/** WM-14: the lowest stature the game draws, 4 stars. */
export const DRAWN_STATURE = 128

/** The people of a role one club of the world keeps busy. */
export const PER_CLUB = Object.fromEntries(
  ROLES.map((role) => [role, QUOTA[role] * POOL_SURPLUS + INTAKE_PER_CLUB[role] * (ACADEMY_SEASONS + COOLDOWN_SEASONS)]),
) as Record<Role, number>

export interface WorldSize {
  leagues: 2 | 3 | 4
  secondDivision: boolean
  clubs: number
  /** The players of each role the world needs. */
  need: Record<Role, number>
  fillsPlayers: boolean
  fillsClubs: boolean
  /** The almanac fills this world alone: enough players of every role and enough clubs. */
  fillsAlone: boolean
}

export interface SizeReport {
  players: Record<Role, number>
  /** The players of each role the game draws: a stature of DRAWN_STATURE or more. */
  drawn: Record<Role, number>
  coaches: number
  referees: number
  clubs: number
  sizes: WorldSize[]
}

const SIZES = ([2, 3, 4] as const).flatMap((leagues) => [false, true].map((secondDivision) => ({ leagues, secondDivision })))

export function sizeReport(files: AlmanacFiles): SizeReport {
  const players = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>
  const drawn = { ...players }
  let coaches = 0, referees = 0
  for (const person of files.people.values()) {
    const p = person as Record<string, any>
    if (p?.player && ROLES.includes(p.player.role)) {
      players[p.player.role as Role]++
      if (typeof p.player.stature === 'number' && p.player.stature >= DRAWN_STATURE) drawn[p.player.role as Role]++
    }
    if (p?.coach) coaches++
    if (p?.referee) referees++
  }
  const clubs = files.clubs.size
  const sizes = SIZES.map(({ leagues, secondDivision }) => {
    const worldClubs = leagues * LEAGUE_CLUBS * (secondDivision ? 2 : 1)
    const need = Object.fromEntries(ROLES.map((r) => [r, Math.ceil(PER_CLUB[r] * worldClubs - 1e-9)])) as Record<Role, number>
    const fillsPlayers = ROLES.every((r) => drawn[r] >= need[r])
    const fillsClubs = clubs >= worldClubs
    return { leagues, secondDivision, clubs: worldClubs, need, fillsPlayers, fillsClubs, fillsAlone: fillsPlayers && fillsClubs }
  })
  return { players, drawn, coaches, referees, clubs, sizes }
}

/** The report as lines of text, for the command line. */
export function sizeLines(report: SizeReport): string[] {
  const { players: p, drawn: d } = report
  const drawnTotal = ROLES.reduce((sum, r) => sum + d[r], 0)
  const n = (count: number, word: string) => `${count} ${count === 1 ? word : word === 'coach' ? 'coaches' : `${word}s`}`
  const lines = [
    `The almanac holds ${n(p.goalkeeper, 'goalkeeper')}, ${n(p.defender, 'defender')}, ${n(p.midfielder, 'midfielder')}, ${n(p.forward, 'forward')}, ${n(report.coaches, 'coach')}, ${n(report.referees, 'referee')} and ${n(report.clubs, 'club')}.`,
    `${drawnTotal} of its players have a stature of 4 stars or more (${DRAWN_STATURE}), the ones the game draws: ${n(d.goalkeeper, 'goalkeeper')}, ${n(d.defender, 'defender')}, ${n(d.midfielder, 'midfielder')}, ${n(d.forward, 'forward')}.`,
    'World size                         clubs   GK    DF    MF    FW   filled alone',
  ]
  for (const s of report.sizes) {
    const name = `${s.leagues} leagues${s.secondDivision ? ' with second divisions' : ''}`
    const lacks = [
      ...ROLES.filter((r) => d[r] < s.need[r]).map((r) => n(s.need[r] - d[r], r)),
      ...(s.fillsClubs ? [] : [n(s.clubs - report.clubs, 'club')]),
    ]
    const cells = [s.clubs, ...ROLES.map((r) => s.need[r])].map((c) => String(c).padStart(5))
    lines.push(`${name.padEnd(34)} ${cells.join(' ')}   ${s.fillsAlone ? 'yes' : `no: the game generates ${lacks.join(', ')}`}`)
  }
  return lines
}
