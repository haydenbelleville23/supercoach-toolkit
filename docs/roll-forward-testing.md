# Testing roll-forward locally

Run the whole roll-forward flow ("Round N plan: did you make these trades?")
without touching your real saved team.

**Why it's safe:** each test server runs on its own port (3101, 3102), and
the browser keeps saved data per address, port included. Your real team on
`localhost:3000` is never read or written. The test servers also use their
own output folders (`.next-rolltest-3101`, `.next-rolltest-3102`), so they
can run beside your usual `npm run dev`.

**What they run:** the 2026 data locked at a round (`DEBUG_AS_OF_ROUND`
with `DEBUG_SEASON=2026`). That pair is allowed only on the dev server: any
`next build` with it stops on purpose (`lib/season/buildGuards.ts`), and
production never needs it.

**The sample team:** `data/samples/roll-forward-test-team.json` is an
**invented** team: real 2026 player ids, made-up squad, cash, trades and
plans. The site never loads it; you bring it in with My Team's Import. One
file covers every scenario:

| | Scenario | Where in the file |
|---|---|---|
| a | One normal trade in Round 11 | Sample Plan A, Round 11: Sam Berry out, Andrew Brayshaw in |
| b | A different trade in the same round (plan choice) | Sample Plan B, Round 11: Sam Berry out, Neil Erasmus in |
| c | A Round 12 trade with a boost | Sample Plan A, Round 12 (boosted): Ben Keays out, Jye Amiss in |
| d | A Rookie (TBC) bought in Round 11 | Sample Plan A, Round 11: Isaac Cumming out, Rookie (TBC) MID #1 in |
| e | Three trades in a bye round | Sample Plan A, Round 13 (a 2026 bye round): Rory Laird → Andrew McGrath, Lachlan McAndrew → Jordon Sweet, Alex Neal-Bullen → Isaiah Dudley |
| f | A half-filled row (only an out) | Sample Plan B, Round 11: James Borlase out, nobody in |
| g | An out who isn't in the squad | Sample Plan B, Round 11: Josh Treacy out, Sam Switkowski in |
| h | A typed price | Sample Plan B, Round 11: Sam Berry out at your price $533,400 (real $508,400) |
| | "Check this trade" on a later round | Sample Plan B, Round 12: Sam Berry out, Sam Walsh in (Berry leaves in Plan A's Round 11) |

Starting numbers: cash $300,000, 20 trades, 3 boosts, as of Round 10.
(Round 12 is also a 2026 bye round, so it allows 3 trades, 4 with the boost.)

## The commands

All from the project folder in PowerShell:

```powershell
npm run dev:rolltest-r10        # 2026 as of Round 10, http://localhost:3101
npm run dev:rolltest-at -- 11   # 2026 as of any round (here 11), same port 3101
npm run dev:rolltest-r11        # 2026 as of Round 11, http://localhost:3102
```

Stop a server with Ctrl+C in its window.

**Stepping a round forward:** stop the 3101 server and start
`npm run dev:rolltest-at -- 11` (then `-- 12`, `-- 13`). It's the same port,
so the same saved team is there. `dev:rolltest-r11` on port 3102 is a
second, separate test team, for starting straight at Round 11.

## Checklist

### 1. Load the sample at Round 10 (no banner)

1. Run `npm run dev:rolltest-r10` and open http://localhost:3101/my-team.
   The yellow bar says "Debug: viewing as of Round 10".
2. Click **Import team** and choose `data/samples/roll-forward-test-team.json`.
3. You should see 31/31 players, a valid squad, cash $300,000, trades 20,
   boosts 3, and **no** "Round … plan" banner.
4. Open the Trade Planner: Sample Plan A and Sample Plan B, rounds from
   Round 11, no banner.

### 2. Step to Round 11 (scenarios a, b, d, f, g, h)

1. Stop the server (Ctrl+C), then run `npm run dev:rolltest-at -- 11`.
   Reload http://localhost:3101/trade-planner. The bar says "as of Round 11".
2. Amber banner: **"Round 11 plan: did you make these trades?"** with two
   boxes and **Apply Sample Plan A** / **Apply Sample Plan B** (b: plan
   choice), plus "I made different trades (edit My Team)" and "Discard".
3. **Apply Sample Plan B** (check only, then Cancel):
   - h: "Out: Sam Berry" with **Real price $508,400** (picked) and **Your
     price $533,400**. "In: Neil Erasmus at $299,700".
   - f and g under **Not applied**: "James Borlase out, nobody in: only one
     player picked" and "Josh Treacy out, Sam Switkowski in: not in your team".
   - Numbers: cash **$508,700**, trades **19**, boosts **3**. Picking "Your
     price" changes cash to **$533,700**.
   - Clear the trades box: **Confirm and save** is disabled with "Set cash,
     trades and boosts to continue." Click **Cancel**.
4. **Apply Sample Plan A** (a, d):
   - "Out: Sam Berry at $508,400 / In: Andrew Brayshaw at $461,500".
   - "Out: Isaac Cumming at $339,500 / In: Rookie (TBC) MID #1" with
     **Who did you bring in?** (MIDs only) and "Keeping the placeholder at
     $99,100".
   - Numbers: cash **$587,300**, trades **18**, boosts **3**.
   - Optional: pick a real player in "Who did you bring in?". Cash changes
     by $99,100 minus his price before Round 11. **Keep the placeholder**
     puts it back.
   - Click **Confirm and save**. The banner goes; My Team shows cash
     $587,300, 18 trades; Brayshaw and Rookie (TBC) MID #1 (TBC badge) are
     in, Berry and Cumming out. Both plans no longer have Round 11.
5. Trade Planner, **Sample Plan B**: its Round 12 row "Sam Berry out, Sam
   Walsh in" now has a red **Check this trade** tag (Berry has gone). The
   row is kept, not deleted.

### 3. Step to Round 12 (scenario c)

1. Stop, run `npm run dev:rolltest-at -- 12`, reload the Trade Planner.
2. Banner "Round 12 plan: did you make these trades?" with both plans:
   Sample Plan A "Ben Keays out, Jye Amiss in" and "Boost used this round.";
   Sample Plan B "Sam Berry out, Sam Walsh in".
3. **Apply Sample Plan A**: "Ben Keays at $360,700 / Jye Amiss at
   $345,000"; cash **$603,000**, trades **17**, boosts **2**. Confirm.
   Round 12 leaves both plans.

### 4. Step to Round 13 (scenario e)

1. Stop, run `npm run dev:rolltest-at -- 13`, reload.
2. Banner "Round 13 plan" with three trades. Apply: no over-the-limit
   warning (Round 13 is a bye round: 3 allowed). Cash **$771,000**, trades
   **14**, boosts **2**. Confirm. No banner after.

(Cash figures assume you kept the placeholder and the real prices in step 2.)

### Other things to try

- **Discard:** at any banner, **Discard**, then "Remove Round N from all
  plans?" **Remove**. Only that round goes from the plans.
- **I made different trades:** on My Team, edit the squad or numbers, then
  **Confirm my Round N team**. The team moves to Round N and the round
  leaves all plans.
- **Applying Plan B in Round 12** instead lists "Sam Berry out, Sam Walsh
  in: not in your team" under Not applied (Berry left in Round 11).
- **Port 3102:** `npm run dev:rolltest-r11`, open http://localhost:3102/my-team,
  Import the sample: the Round 11 banner shows straight away.

## Reset

To start again on a test port, clear that port's saved data:

- In the browser on that page (e.g. http://localhost:3101), press F12, then
  **Application** → **Storage** → **Clear site data**. Or in the Console:
  `localStorage.clear()`, then reload.

This clears only that address (`localhost:3101` or `localhost:3102`), never
`localhost:3000`.

## Back to normal

1. Stop the test servers (Ctrl+C).
2. Carry on with your usual `npm run dev` / `npm run dev:2027` on port 3000:
   your real team is there, untouched.
3. Optional: delete the `.next-rolltest-3101` and `.next-rolltest-3102`
   folders (ignored by git) to free disk space.
