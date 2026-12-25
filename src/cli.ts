#!/usr/bin/env node
// ofa: the Open Football Almanac validator. Run `ofa help` for its commands.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildCommand, formatCommand, migrate, sqliteCommand, validateCommand, type CommandResult } from './commands.ts'
import { sizeLines } from './sizes.ts'
import { FORMAT_VERSION } from './validate.ts'

const USAGE = `ofa ${FORMAT_VERSION}: the Open Football Almanac validator

  ofa validate [folder]           check the almanac and report its size
  ofa build [folder]              write build/almanac.json, the file the game downloads
  ofa format [folder]             rewrite every file in the canonical form
  ofa sqlite [folder] [--out f]   write the almanac as an SQLite database (build/almanac.sqlite)
  ofa migrate [folder]            bring an almanac to 1.x, at the version its fields need, and rebuild it

The folder is the current one when absent. Add --json for a machine-readable result.
Exit status: 0 when the almanac passes, 1 when it is refused, 2 on a usage error.`

function print(result: CommandResult, json: boolean): number {
  if (json) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
    return result.refusals.length ? 1 : 0
  }
  for (const r of result.refusals) process.stdout.write(`refused  ${r.code.padEnd(14)} ${r.file}${r.pointer ? `#${r.pointer}` : ''}  ${r.message}\n`)
  for (const n of result.notes) process.stdout.write(`note     ${n.file}${n.pointer ? `#${n.pointer}` : ''}  ${n.message}\n`)
  for (const w of result.written) process.stdout.write(`wrote    ${w}\n`)
  if (result.sizes) process.stdout.write(`${sizeLines(result.sizes).join('\n')}\n`)
  process.stdout.write(result.refusals.length ? `${result.refusals.length} refusal${result.refusals.length === 1 ? '' : 's'}.\n` : 'The almanac passes.\n')
  return result.refusals.length ? 1 : 0
}

export async function main(argv: string[]): Promise<number> {
  const json = argv.includes('--json')
  const args = argv.filter((a) => a !== '--json')
  const outAt = args.indexOf('--out')
  const out = outAt >= 0 ? args.splice(outAt, 2)[1] : undefined
  const [command, folder = '.', ...rest] = args
  if (rest.length || (outAt >= 0 && (!out || command !== 'sqlite'))) {
    process.stderr.write(`${USAGE}\n`)
    return 2
  }
  switch (command) {
    case 'validate':
      return print(validateCommand(folder), json)
    case 'build':
      return print(buildCommand(folder), json)
    case 'format':
      return print(formatCommand(folder), json)
    case 'sqlite':
      return print(await sqliteCommand(folder, out), json)
    case 'migrate': {
      const r = migrate(folder)
      if (!json && !r.refusals.length && r.from !== r.to) process.stdout.write(`version  ${r.from} to ${r.to}\n`)
      if (!json && r.moved.length) process.stdout.write(`moved    ${r.moved.join(', ')} into extensions.footballReborn\n`)
      return print({ refusals: r.refusals, notes: [], written: r.written }, json)
    }
    case 'help':
    case '--help':
    case undefined:
      process.stdout.write(`${USAGE}\n`)
      return command === undefined ? 2 : 0
    default:
      process.stderr.write(`unknown command ${command}\n\n${USAGE}\n`)
      return 2
  }
}

const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : ''
if (invoked === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2))
