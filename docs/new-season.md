# Starting a new season (2027)

The site shows one season at a time. Adding next season's data changes
nothing on the live site until you switch it.

## The switch

- `ACTIVE_SEASON` in `lib/season/seasonYear.ts` is the committed setting
  (2026). Change it to 2027 when you want the live site to show 2027.
- `DEBUG_SEASON=2027` shows 2027 locally without changing anything:
  `npm run dev:2027`. Like `DEBUG_AS_OF_ROUND`, it is only ever an
  environment variable (never in a committed file, `next.config.ts` or
  Vercel), so production ignores it. The two can't be combined.
- The season's **phase** is derived from the data:
  - `preseason`: no round completed yet;
  - `inseason`: at least one round completed;
  - `complete`: the last fixtured round is completed.

## What a preseason looks like

- **Fixture Difficulty** works. Opponent difficulty comes from last
  season's final data, applied to the new fixtures (rules:
  [fixture-difficulty.md](fixture-difficulty.md)). Every round with
  fixtures is shown, with byes, Rest and Next 5. Without last season's
  data, the fixtures are shown without values, and the page says so.
- **Home page**: the tiles, with no banner.
- **Projector, Cash Cows, Trade Planner, My Team and Live Scores** show a
  notice linking to Fixture Difficulty, instead of last season's prices.
- **Results** opens on the latest season with completed games (last
  season). The Year selector lists this season too ("No games yet" until
  it has some), and the year is in the address (`?year=2026`).
- **Saved teams and plans are per season.** 2026 keeps its saved team under
  the key it always had. 2027 starts empty, and nothing is migrated. A
  "start from your 2026 team" option would be a later feature.

## Getting the fixtures (three routes)

No route runs on its own: you choose and run one.

### 1. Import a CSV

```
npm run import:fixtures -- --season 2027 --file path/to/fixtures-2027.csv
```

Columns (header row required):

| Column | Example | Notes |
| --- | --- | --- |
| round | 1 | 0 to 24 |
| home | COL | Our three-letter code or a known name ("Magpies", "GWS Giants") |
| away | Carlton | As above |
| venue | MCG | |
| kickoff | 2027-03-11T19:30:00+11:00 | ISO 8601 **with an offset** (+11:00 daylight saving, +10:00 after) |
| notes | | Optional |

The importer prints a report: rounds, games per round, games per team, and
byes per round and per team (a bye is a team with no game that round). It
doesn't guess, and nothing is written when there are:

- **Errors**: unknown teams, a team playing itself, a duplicate game, a team
  with two games in a round, bad or offset-less kickoffs, or rounds outside
  0 to 24.
- **Warnings**, unless you pass `--allow-warnings`: teams with different
  game counts, rounds with no games, or a game with no venue.

It writes `data/2027/fixtures-raw.json` in the same shape as the downloaded
file, so every page reads it unchanged. An existing file is only replaced
with `--force`. `--dry-run` reports without writing.

**The source of any CSV you supply is your responsibility.** Use a fixture
you're allowed to use, and check the report against it.

### 2. Download from AFL SuperCoach (public endpoint)

```
npm run download:fixtures -- --season 2027 --dry-run   # list the URLs, no requests
npm run download:fixtures -- --season 2027
```

One public request per round (no login), with the same polite delay as
before. It stops at once on HTTP 401, 403 or 429, writes nothing, and must
not be retried or worked around. A round the endpoint returns no games for
is reported by round number. If no round has games, nothing is written
(the fixture probably isn't released yet). The season defaults to the one
the site shows.

### 3. The invented sample (local testing only)

```
npm run generate:sample-fixtures   # writes data/2027/fixtures.sample.json
npm run dev:2027
```

The sample is made up: Rounds 0 to 24, an Opening Round, byes in Rounds 2
to 4 and 12 to 16, and two byes per team. It is checked with the importer's
validation before it's written. It's only loaded with `DEBUG_SEASON=2027`
and no real `data/2027/fixtures-raw.json`, and it's labelled "Sample
fixtures (invented, for testing)" wherever fixtures are shown. It never
loads in production; a test checks this.

## The new-season pipeline

`npm run new-season -- <command>` (scripts/new-season.ts, logic in
lib/newSeason/). Every command takes `--season` (default: `ACTIVE_SEASON`,
so pass `--season 2027` until the switch) and `--dry-run`, which prints
the URLs and counts and makes **no** request and writes nothing.

| Command | Requests | Writes |
| --- | --- | --- |
| `probe` | at most 6 in total, retries included | raw responses in `scripts/output/new-season/{season}/` (gitignored) |
| `players [--force] [--file <path>] [--allow-path-year-mismatch]` | 1 (none with `--file`) | `data/{season}/players-list.json`, `data/{season}/additions/{date}-players.json`; never under `data/2026/` |
| `inspect --file <path>` | none | nothing (prints a report) |
| `details [--refresh]` | 1 per listed player not yet saved | `data/{season}/player-details/{id}.json` (gitignored for 2027 on) |
| `fixtures [--validate-only] [--allow-warnings]` | 25 (via `download:fixtures`) | `data/{season}/fixtures-raw.json` |
| `snapshot --label launch\|march\|draft` | none | `data/{season}/snapshots/{date}-{label}.json` |
| `base-mn [--select launch-prices\|price-changes] [--force]` | none | `data/{season}/base-mn.json` |
| `status` | none | nothing |

Rules for every request: public AFL SuperCoach endpoints only, no login,
cookies, keys or subscriber parameters (the URL is checked before it's
sent; `players-cf` is refused). The same User-Agent as the other
downloaders, one request at a time, at least 250ms apart. **HTTP 401, 403
or 429 stops the whole run at once**; don't retry it or work around it.
Player ids are never scanned or guessed: `details` only fetches ids from
the public list. Subscriber-only field names are stripped from anything
saved.

What each command checks:

- **players**: diffs the new list against the saved one (new and removed
  players, team and position changes) and against last season by
  `feed_id` (players who can't be linked, club and position changes; ids
  usually change between seasons, so `feed_id` is the key). It **refuses to
  write and exits non-zero** on a count drop of more than 10%, duplicate
  ids or a missing `feed_id`, unless `--force`. Safe to re-run: each run
  writes a new dated additions report.
- **details**: resumable; existing files are skipped unless `--refresh`.
- **fixtures**: runs the existing downloader, then validates the file with
  the CSV importer's rules and prints games per round, per team and the
  byes. If the download fails validation, the previous file is put back
  and the rejected copy is kept in `scripts/output/`. The CSV importer
  stays the fallback.
- **snapshot**: every player's price (from their details, else the list),
  the player count, the pool total (the anchor total) and the players new
  since the previous snapshot. Never overwrites: the same day and label
  again gets `-2`.
- **base-mn**: a starting price is about baseMN x last season's average, so
  for players with 15+ games last season, baseMN_i = price / average. It
  prints the median (the estimate), the quartiles, the players used and
  the 10 most deviant players (often priced by another rule, such as a long
  injury), and flags an interquartile range over 20. Checked on 2026: its
  round 0 prices against 2025 averages give 5411.47 (IQR 0.63), against the
  backtested 5412.15. Later, once players have three scores, the second
  method (the 3b/a regression on real price changes) is added and the
  difference printed; `--select price-changes` makes it the season's value.
  It never edits code. 2026's file holds the backtested value and isn't
  replaced without `--force`.

The engine reads each season's baseMN from `data/{season}/base-mn.json`
(lib/priceEngine/baseMagicNumber.ts imports each season's file: a new
season needs one import line and its file). Until a season's file has a
value, projections use the latest earlier season's.

## Building the season's players file

`buildPlayersDataset.mjs`, `build-players-normalised.ts`, `update-weekly.mjs`
and `build-games.ts` take `--season` (default `ACTIVE_SEASON`). Everything
here reads local files only: **no network requests**.

```
npm run build:players -- --season 2027              # both steps, the same flags passed to each
npm run build:players -- --season 2027 --from-list  # ignore any details: everyone from the list
```

(`build:players:complete` and `build:players:normalised` still run one step
each.)

### The list-first rule (2027 on)

A season with `data/{season}/players-list.json` is built **list-first**:

- **From the list:** every player, and his id, name, team, positions,
  feed_id, and last season's games and average.
- **From the per-player details,** when they exist: only the history (round
  scores, per-round prices and price changes) and the price, taken from the
  latest priced round.
- **A listed player with no details file,** or every player when the
  details folder is missing: built from the list alone, with 0 games, an
  empty history, the list's price and no breakeven (shown as a dash). This
  is automatic; `--from-list` does it for everyone, ignoring any details.
- The build prints `List-first: built N players from the list alone, M with
  details.`
- Last season's games and average fall back to our 2026 data (by feed_id)
  when neither source has them.

2026 has no list and is built from its details, exactly as before.

### The cross-check

Where a player has both a list entry and details, the build compares team,
positions (as a set) and price, then prints:

```
Cross-check against the list (702 players with details): team 3, positions 12, price 40. Same positions in another order: 9 (not a mismatch).
  team: first 3 of 3 (the list's value is used):
    Lachie Neale (1771): list COL, details BRL
  ...
```

How to read it:

- **Team.** The details still show last year's club (a trade the details
  haven't caught up with), or the list is wrong. The list's team is used
  either way.
  - **If more than 5% of the compared players differ, the build stops.**
    That usually means stale details; check a few against the real trades.
    Re-run with `--accept-detail-mismatch` to write anyway, with the list's
    teams.
- **Positions.** A real position change between the two sources. The list's
  positions are used. The same positions in another order are only counted,
  not reported as a mismatch.
- **Price.** The details' latest priced round differs from the list: normal
  once rounds have been played, because the list may hold the launch price.
  The details' price is used.

The other checks still stop the build (exit 1, nothing written):

- a player with neither details nor a list price;
- the Player type (players-normalised.json is checked with the same loader
  the site uses);
- stale rounds (a player with details not priced to the league's latest
  round).

The latest snapshot's prices are compared too, and differences are
reported.

### Offline launch build

Before the per-player details exist, `npm run build:players -- --season
2027` builds `data/2027/players-normalised.json` from the list alone (791
players, about 0.26MB). It's small enough to commit; the raw
`players-complete.json` stays gitignored.

Once that file exists, the tools open with 2027's prices (see "What the
site shows" below). Fixture Difficulty keeps using 2026's final data, with
2026's file loaded beside it, until 2027 completes a round.

## Player links across seasons

A player's id changes between seasons (only 54 of 2026's 812 ids stayed the
same in 2027, and most were reused for other players), but his feed_id
doesn't. Every link the site makes to the Projector uses `?p=<feed_id>`,
resolved to the shown season's player (lib/players/playerLink.ts); the
results archive's 2026 files carry each player's feed_id for this. Old
`?player=<id>` links still work while the season shown is 2026; for any
other season they're ignored (the Projector opens on its default player,
with no error). Saved teams and watchlists are per season and keep their
ids.

## What the site shows for a new season

- **No players file yet:** the Projector, Cash Cows, Trade Planner, My
  Team and Live Scores show the preseason notice. The home page has no
  banner.
- **Players file, before Round 1:** the tools work with 2027's prices (no
  note). A returning player with fewer than 3 games projects at last
  season's average shrunk toward the season's target (2026: the pool
  average; 2027: 50; PRIOR_SEASON_SHRINK_TARGET), w = prevGames /
  (prevGames + 8) (lib/planner/projectionConfig.ts), blended with his own
  games until he has 3; a player with no history stays at 50. Cash Cows
  shows a player without two scores the breakeven for his third game. Such scores carry
  "based on last season" in their accessible label (screen readers), and
  the PROJ / Score column tooltips say "Before Round 1 this uses last
  season's average"; overrides win.
- **Anchor total:** the first projected price changes are anchored on the
  latest snapshot's pool total (inlined at build time). Without a snapshot
  the loaded prices' total is used, and the note says so.
- **Round 1 completed:** no note; everything as in 2026.

## Tests across the switch

The tests load the 2026 data, so the season they see is pinned to 2026
(`tests/setup/pinSeason.ts`), whatever `ACTIVE_SEASON` says. Before the
switch, check that it changes nothing:

```
npm run test:season2027
```

It runs the whole suite with `ACTIVE_SEASON` simulated as 2027, and must
pass. The one test that records the committed setting ("the committed
ACTIVE_SEASON ... is 2026 until the switch", in
`tests/season/seasonSwitch.test.ts`) is skipped there; the switch commit
changes it to 2027. Tests about the 2027 state set `DEBUG_SEASON` or mock
the season themselves, and the pin respects that.

## Testing the site as at launch (before AFL SuperCoach opens 2027)

```
npm run generate:sample-players   # data/2027/players-normalised.sample.json (INVENTED)
npm run dev:2027
```

The sample is made from our 2026 data: each player's Round 24 price is his
2027 starting price and his 2026 games and average are his previous-season
figures, plus six invented rookies with no history. It loads only with
`DEBUG_SEASON=2027` and no real `data/2027/players-normalised.json`, is
labelled "Sample 2027 data (invented, for testing)" in the debug banner
and an amber label on the tools, and never loads in production (a test
checks).

## Launch day (when AFL SuperCoach opens 2027)

You run these by hand. Check each step's output before the next.

1. `npm run new-season -- probe --season 2027 --dry-run`, then without
   `--dry-run`. Read the summary: the list's status and count, whether ids
   are new (link by `feed_id`), and whether the detail has a round 0
   (starting) price, team, positions and previous-season totals.
2. `npm run new-season -- players --season 2027`. Read the diff. If it
   refuses, find out why before using `--force`.
3. `npm run new-season -- details --season 2027` (about 3.5 minutes for
   ~810 players). Re-run to resume after a failure.
4. `npm run new-season -- fixtures --season 2027` (or the CSV importer).
5. `npm run new-season -- snapshot --label launch --season 2027`.
6. `npm run new-season -- base-mn --season 2027`. Check the median against
   last season's (5412.15), the spread and the deviant players.
7. `npm run build:players:complete -- --season 2027`, then
   `npm run build:players:normalised -- --season 2027`. Both must finish
   without errors.
   Then `npm run fixture-cells -- --season 2027` (Fixture Difficulty's
   sums; see [fixture-difficulty.md](fixture-difficulty.md)). For a season
   that isn't in it yet, add its file to
   `lib/fixtureDifficulty/seasonCellsFiles.ts` (a test checks).
   Then `npm run earlier-season -- --season 2027`: the season-before-last
   average for players who missed last season (they project it, plain,
   until they play; `lib/planner/earlierSeason.ts`). For a season that
   isn't in it yet, add its file to `lib/planner/earlierSeasonFiles.ts`.
8. Review: `npm run new-season -- status --season 2027`, then
   `npm run dev:2027` (the real players and fixtures now win over the
   samples). Run the tests.
9. Commit `data/2027/players-list.json`, `additions/`, `snapshots/`,
   `base-mn.json`, `fixtures-raw.json`, `players-normalised.json`,
   `fixture-difficulty-cells.json` and `earlier-season-averages.json` (not
   `player-details/` or `players-complete.json`, which are gitignored).
10. Do the switch, in this order (the checklist below).

### Switch-day checklist (Vercel)

In Vercel: Project > Settings > Environment Variables, for **Production and
Preview**.

Remove (none of these may be set when the season shown is 2027):

| Variable | Why |
| --- | --- |
| `DEBUG_AS_OF_ROUND` | Locks the site to a 2026 round. The build **fails on purpose** if it's still set once the season shown isn't 2026. |
| `DEBUG_SEASON` | Loads invented sample data. A production build **fails on purpose** if it's set. |
| `SHOW_INTERNAL_PAGES` | Makes /magic-number, /engine and /debug public. A production build prints a warning if it's `true`. |

Set:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | The public site address, e.g. `https://supercoach-toolkit.vercel.app` (no trailing path) |

Then, in this order:

1. Remove the variables above (Production and Preview).
2. Change `ACTIVE_SEASON` to 2027 in `lib/season/seasonYear.ts` (on a branch).
3. Merge to main.
4. Check the deployment: the build log has no "Build stopped by the debug
   settings" error; the live site has the tools on 2027 prices (with
   "based on last season" in the PROJ tooltip), no home banner, Fixture
   Difficulty on the 2027 fixtures, Results on 2026, no
   debug banner, and Live Scores quiet until 2027 games start (the feed is
   `liveScoring2027.json`, built from the season; another season's games
   are ignored).

If the build fails with "Build stopped by the debug settings", a variable
from the table above is still set: remove it and redeploy.

After each round: `npm run update:weekly -- --season 2027` (refreshes the
list, re-downloads every listed player, rebuilds both files, the fixtures,
Fixture Difficulty's sums (`npm run fixture-cells`), the earlier-season
averages (`npm run earlier-season`) and the results archive; stops on 401,
403 or 429). Commit `data/2027/fixture-difficulty-cells.json` and
`data/2027/earlier-season-averages.json` with the rest.

## March additions and the mid-season draft

1. `npm run new-season -- players --season 2027`: the report lists the new
   players (and any removed or moved).
2. `npm run new-season -- details --season 2027` (only the new players are
   downloaded).
3. `npm run new-season -- snapshot --label march --season 2027` (or
   `--label draft`): records the new players and the new pool total.
   Then rebuild: `npm run build:players:complete -- --season 2027` and
   `npm run build:players:normalised -- --season 2027`.
4. Check the accuracy log for the next round
   (`node scripts/accuracy-log.ts --round N --season 2027`): new players
   enter at their own price and change the anchor total, so watch its
   baseMN drift warning that round.
5. Commit the list, the additions report and the snapshot.

## A soft-launch or saved player list

Before AFL SuperCoach opens a season, its team picker may already load the
new season's players from a different public path, sometimes still named
for last year, such as `/2026/api/afl/classic/v1/teampicker/players`. Two
ways to use it:

### Find the public path

1. In your browser, open the AFL SuperCoach team picker. Open the developer
   tools' **Network** tab (filter: Fetch/XHR) and reload.
2. Find the request that returns the list of players: a JSON array, or an
   object with a players list. Copy only its **path** (from `/` up to, but
   not including, any `?`).
3. **Incognito check**: open a private window, not logged in, and paste the
   full URL. If it doesn't return the list there, it isn't public: don't
   use it (and never copy cookies, tokens or `subid`/`subkey` parameters).

### Use it as the players path

```
NEW_SEASON_PLAYERS_PATH=/2026/api/afl/classic/v1/teampicker/players
```

Put that in `.env.local` (never commit a value). The setting may be a path
or a full `https://www.supercoach.com.au/...` URL; `{season}` in it is
replaced by `--season`. Before any request it is normalised (lower case)
and checked, and refused with the rule's name if it breaks one: https only;
host exactly `www.supercoach.com.au`; no user name, password or port; no
query string or fragment; no backslashes, `.` or `..` segments or
percent-encoded characters; only letters, digits, `/ _ -` and `{season}`;
no credential-like word anywhere in the path (subid, subkey, token, key,
auth, session, cookie, login, password, secret: matched as substrings, so a
harmless false refusal is possible); and it must be an
`/YYYY/api/afl/classic/v1/...` path, as for every pipeline request.
`probe` and `players` both use it; `probe --dry-run` prints the path.

### Or save the JSON by hand

In the Network tab, right-click the request and copy or save the
**response** (not the request headers) as a `.json` file under
`scripts/output/new-season/2027/` (gitignored), e.g.
`scripts/output/new-season/2027/teampicker-players.json`. Raw files stay in
gitignored folders; only `data/2027/players-list.json` (allow-listed fields)
is committed. `--file` reads it with no request, with the same
subscriber-field stripping and allow-listed fields as a fetched list. The
file must be inside this project's `scripts/output/` or `data/` (a relative
or absolute path).

### Inspect it first

```
npm run new-season -- inspect --file scripts/output/new-season/2027/teampicker-players.json --season 2027
```

Offline. It prints only counts, field names, shares and numbers, never a
player's name or id: the top-level shape (an array, or an object and the key
holding the players), the player count, the first player's fields and how
often each field appears, the missing rate of price, team, positions,
feed_id, previous games and average, the price spread (min, quartiles, max
and how many at the minimum), how many link to 2026 by feed_id and how many
are new, how many subscriber-only field names it holds (names only), and a
verdict.

If the records aren't in the 2025/2026 shape, it lists the missing fields
and prints a mapping template with a `"?"` for each one it can't fill in
(nothing is guessed). To use it: fill in `LIST_ADAPTER_MAPPING` in
`lib/newSeason/listAdapter.ts`, set `LIST_ADAPTER_ENABLED = true` (the one
constant to edit) and run `inspect` again. The adapter is off by default.

### Then write the list

```
npm run new-season -- players --season 2027 --file scripts/output/new-season/2027/teampicker-players.json
```

(or, with the path set, `npm run new-season -- players --season 2027`).

- **Content checks, for every non-default source** (`--file`, or a
  `NEW_SEASON_PLAYERS_PATH` that differs from the default): at least 20
  players not in our 2026 list (new draftees and rookies); at least 95% with
  a price; and no more than 90% of players linked to 2026 at exactly their
  2026 round-24 price (which would suggest stale 2026 data). If any fails,
  or can't be checked (for example no 2026 data to compare with), nothing
  is written, and the report says which. `--force` doesn't override them.
- **The year rule**: if the path, or the file's name, folder or top-level
  `season`, names a different year from `--season` (as the 2026 soft-launch
  path does), the command refuses unless you add
  `--allow-path-year-mismatch`. The content checks still decide. A file
  with no year in its name (e.g. `teampicker-players.json`) is checked all
  the same.
- The players command never writes under `data/2026/`.

### When the game launches

The soft-launch path may change or disappear when AFL SuperCoach opens the
season. Then switch back to the normal list:

1. Remove `NEW_SEASON_PLAYERS_PATH` from `.env.local` (or leave it empty).
2. `npm run new-season -- probe --season 2027 --dry-run`: the path should
   say "(default)", `/{season}/api/afl/classic/v1/players`.
3. `npm run new-season -- probe --season 2027`, then `players` as usual.
   The players diff shows any changes against the list saved from the
   soft-launch source.

## When an endpoint fails

- **401, 403 or 429**: the run stops at once and says how far it got. Don't
  retry or work around it. Wait (hours, not minutes), and if it repeats,
  stop: the endpoint may not be public for this season. Use the CSV
  importer for fixtures.
- **404 for one player**: recorded in `player-details/_failures.json`; the
  rest carry on. Re-run `details` later.
- **5xx or a network error**: retried up to 4 times with backoff, then
  recorded as a failure. Re-run later (details resume).
- **The list isn't a list, or is empty**: nothing is written. SuperCoach
  probably hasn't opened the season yet.
- **players refuses (anomalies)**: compare with the probe and the previous
  list. Use `--force` only once you know why (for example, a genuine
  delisting wave).
- **fixtures fails validation**: the previous file is kept. Read the
  errors, and fall back to the CSV importer if needed.
