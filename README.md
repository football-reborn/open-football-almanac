# Open Football Almanac

An open format for almanacs of football people and clubs: players, coaches and referees, with their ratings, positions, careers and looks, and the clubs and nations they played for, with kits, crests and trophies. An almanac is a folder of JSON files in a Git repository; Football Reborn builds its world from one, and any game or tool can read it.

This repository holds:

- [`schemas/`](schemas): the JSON Schemas of format 1.2;
- [`docs/format.md`](docs/format.md): the format, file by file, with its ids, versioning rule, canonical form, fingerprint and refusal codes;
- [`docs/authors-guide.md`](docs/authors-guide.md): what Football Reborn does with each field, for anyone writing an almanac;
- [`src/`](src): the validator, `ofa`, with the one canonical writer;
- [`fixtures/valid`](fixtures/valid): a small almanac of invented people and clubs that passes.

## Using the validator

It needs Node.js 22.18 or later and nothing else.

```
git clone https://github.com/football-reborn/open-football-almanac
node open-football-almanac/src/cli.ts validate path/to/my-almanac
node open-football-almanac/src/cli.ts build path/to/my-almanac
```

`validate` lists every refusal with its code, file and place, and reports which world sizes the almanac fills alone. `build` writes `build/almanac.json`, the file a game downloads; commit it with the change that produced it, and publish each version as a release on that commit ([authors' guide](docs/authors-guide.md#publishing-a-version)). `format` rewrites the files in the canonical form, `sqlite` writes a database to query, and `migrate` brings an almanac of an older major version to 1.x, or raises its version to the newest field it holds, and rebuilds it.

The entry `open-football-almanac/browser` validates, formats and builds an almanac held in memory, in a browser ([format](docs/format.md#in-a-browser)).

`npm test` runs the validator's tests.

## Licence

The code and the schemas are under the MIT licence. Each almanac states its own licence in its manifest.
