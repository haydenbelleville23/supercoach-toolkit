# Footynomics

## Vision

Build the fastest, easiest and most accurate AFL SuperCoach analysis platform.

The platform should provide powerful insights while remaining simple enough that a coach can get the answer they need in under 10 seconds.

---

# Project Principles

## 1. Speed First

- Fast page loads
- Fast calculations
- Minimal clicks

## 2. Mobile First

Most users will access the site from their phone.

Every page should work beautifully on mobile before desktop.

## 3. Accuracy Above Everything

Never invent data.

If data is unavailable, display:

"Data unavailable"

rather than guessing.

## 4. Build Once

Every calculation should exist in one place.

One projection engine should power:

- Price Projector
- Trade Planner
- Cash Cow Finder
- Future tools

## 5. Keep Costs Near Zero

Until the site gains traction:

- Free hosting
- Free database
- Manual weekly data updates if required
- No paid APIs unless justified

## 6. Respect the User

Ads should never interfere with usability.

The goal is to build a site people want to revisit every week.

---

# Status (December 2026)

Live on Vercel. Built and in use:

- **My Team**: the squad, cash, trades and boosts, and a watchlist, saved
  in the browser (per season), with export and import.
- **Price Projector**: a player's price round by round for any scores,
  with projected scores (season average, matchup adjustment, last season's
  average shrunk toward the pool before Round 1).
- **Cash Cows**: projected cash generation, breakevens and price rises for
  every player. +1R, +3R and +5R are price moves over the next 1, 3 and 5
  rounds; with a bye in the window the move runs to the last round he
  plays in it (marked with a dot: "Includes a bye: covers N of M rounds"),
  and it's a dash only with no game in the window or when the window runs
  past the final round. PEAK $ is the rise until the price stops rising,
  PEAK RD the round it stops (names in lib/cashcows/columnLabels.ts).
  It lists every player with at least one score this season, and everyone
  before Round 1 (including straight after Opening Round); players yet to
  play mid-season are hidden, counted in the "Showing N of M players" line
  (with an info popover by reason) and listed at the end when searched for
  (lib/cashcows/eligibility.ts). BE is a dash until a player has two
  scores. Masked tokens in names ("Alex *** Condon") are removed in
  lib/players/cleanName.ts.
- **Trade Planner**: trades round by round, up to three plans, with cash,
  trades, boosts and byes carried forward and prices projected each round.
- **Fixture Difficulty**: opponents' difficulty by position, round by
  round, with Rest and Next 5.
- **Live Scores and Results**: live AFL SuperCoach scores during games
  (DFS Australia feed) and a results archive.
- **Which ruck are you?**: a share-friendly quiz.

The data comes from public sources only (docs/api-research.md); the
pricing engine is our own scaled model, fitted to published prices.

# Roadmap

Next:

- The 2027 season switch (docs/new-season.md).
- Accounts and cross-device sync (designed; not started).
- Enforcing the Content-Security-Policy (docs/security-headers.md).

Later:

- Ownership, when a public source exists.
- Notifications.

---

# Technical Stack

Frontend

- Next.js
- React
- TypeScript
- Tailwind CSS

Backend

- Next.js API Routes

Database

- Supabase (planned)

Hosting

- Vercel

Version Control

- Git
- GitHub

---

# Monetisation

Primary

- Google AdSense

Future

- Premium features
- Sponsorships
- Affiliate partnerships

---

# Development Standards

- Clean code
- Reusable components
- Mobile first
- Fast performance
- Accessibility considered
- SEO friendly

---

# Decisions Log

## 2026-07-15

- Project started.
- TypeScript retained.
- Build as a public website from day one.
- Manual weekly data updates initially.
- Investigate SuperCoach data before implementing automation.
- Design with Google AdSense compatibility in mind.
# Non-Negotiables

- Never sacrifice accuracy for speed.
- Keep the interface simple.
- Every feature must solve a real SuperCoach problem.
- Prefer maintainable code over clever code.
- Minimise ongoing costs wherever possible.
- Build for mobile first.
- Keep advertisements unobtrusive.
## Projection Data Policy

The site uses public data only: AFL SuperCoach's public per-player records,
player list and fixtures, and the DFS Australia live feed. Nothing tied to
a subscription is downloaded, stored or shown, including AFL SuperCoach's
own projections, breakevens, projected prices and ownership (see
docs/api-research.md; the field names are stripped wherever data is saved).

Projections, breakevens and projected prices are our own: the scaled price
engine (calibrated against actual published prices, about $25 average
error in 2026) and our projected scores. The accuracy log
(npm run accuracy:log) checks the engine each round.
