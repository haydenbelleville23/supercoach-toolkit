/**
 * The list adapter hook: OFF by default.
 *
 * The players command expects each record in the 2025/2026 list shape
 * (id, first_name, last_name, team {id, abbrev}, positions, feed_id,
 * price, previous_games, previous_average, ...). If a new source's records
 * have another shape, `npm run new-season -- inspect --file ...` prints
 * the field-to-field mapping an adapter would need. Read that report
 * first; then, only if the mapping is right:
 *
 *   1. fill in adaptRecord below from the report's mapping;
 *   2. set LIST_ADAPTER_ENABLED to true (the one constant to edit);
 *   3. run inspect again: it reports the adapted shape.
 *
 * The adapter is a pure function: one raw record in, one record in the
 * expected shape out (keys it can't find are left out, never guessed).
 * Subscriber-only fields are stripped before and after it runs.
 */

export const LIST_ADAPTER_ENABLED = false;

type RawRecord = Record<string, unknown>;

/** Reads a dotted path ("team.abbrev", "player.info.price") from a record. */
export function pick(record: unknown, dottedPath: string): unknown {
  let value: unknown = record;
  for (const key of dottedPath.split(".")) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
    value = (value as RawRecord)[key];
  }
  return value;
}

/** The expected field -> where it is in the new shape (a dotted path). */
export type FieldMapping = Partial<Record<ExpectedField, string>>;

export const EXPECTED_FIELDS = [
  "id",
  "first_name",
  "last_name",
  "team_id",
  "team.abbrev",
  "positions",
  "feed_id",
  "price",
  "previous_games",
  "previous_average",
  "previous_total",
  "active",
  "locked",
  "injury_suspension_status",
  "played_status.status",
] as const;
export type ExpectedField = (typeof EXPECTED_FIELDS)[number];

/** Builds a record in the expected shape from a mapping (unmapped fields are left out). */
export function applyMapping(raw: unknown, mapping: FieldMapping): RawRecord {
  const out: RawRecord = {};
  for (const [field, from] of Object.entries(mapping) as [ExpectedField, string][]) {
    const value = pick(raw, from);
    if (value === undefined) continue;
    if (field === "team.abbrev") out.team = { ...((out.team as RawRecord) ?? {}), abbrev: value };
    else if (field === "played_status.status") out.played_status = { status: value };
    else out[field] = value;
  }
  return out;
}

/**
 * The mapping the adapter uses. Fill this in from inspect's report, e.g.
 *
 *   id: "player_id",
 *   first_name: "name.first",
 *   last_name: "name.last",
 *   "team.abbrev": "club.code",
 *   positions: "positions",
 *   feed_id: "feed_id",
 *   price: "pricing.current",
 *   previous_games: "prev.games",
 *   previous_average: "prev.avg",
 */
export const LIST_ADAPTER_MAPPING: FieldMapping = {};

/** One raw record in the new shape -> the expected shape. */
export function adaptRecord(raw: unknown, mapping: FieldMapping = LIST_ADAPTER_MAPPING): RawRecord {
  return applyMapping(raw, mapping);
}

/** The adapter, when enabled; null otherwise (records are used as they are). */
export function activeAdapter(enabled: boolean = LIST_ADAPTER_ENABLED): ((raw: unknown) => RawRecord) | null {
  return enabled ? (raw) => adaptRecord(raw) : null;
}
