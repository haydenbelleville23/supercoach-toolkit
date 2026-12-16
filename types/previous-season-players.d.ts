// Resolved by next.config.ts (and vitest.config.ts) to last season's
// players-normalised.json, or a no-data stub. See lib/season/dataSource.ts.
declare module "previous-season-players" {
  const data: unknown;
  export default data;
}
