/**
 * npm run new-season -- inspect --file <path> --season YYYY
 *
 * An offline look at a saved player list, to decide whether the players
 * command can use it. It prints ONLY counts, field names, shares and raw
 * numbers (prices): never a player's name, id or any other value. Field
 * names of the subscriber-only list are counted and named, never their
 * values.
 */
import { EXPECTED_FIELDS, pick, type ExpectedField } from "./listAdapter";
import { prepareRecords, type ListShape } from "./listSource";
import { buildPlayersListFile, type ListEntry } from "./playersList";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const pct = (part: number, whole: number) => (whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`);

/** Keys described safely: numeric-looking or very many keys are summarised, not listed. */
function describeKeys(keys: string[]): string {
  if (keys.length === 0) return "(none)";
  const numeric = keys.filter((key) => /^\d+$/.test(key)).length;
  if (numeric > 0 || keys.length > 40) return `${keys.length} keys (${numeric} numeric; not listed)`;
  return keys.sort().join(", ");
}

/** Dotted paths of a record's fields (arrays as name[]), up to three levels. */
function fieldPaths(value: unknown, prefix = "", depth = 0, out: string[] = []): string[] {
  if (!isRecord(value) || depth > 2) return out;
  for (const [key, item] of Object.entries(value)) {
    if (/^\d+$/.test(key)) continue;
    const name = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(item)) out.push(`${name}[]`);
    else if (isRecord(item)) fieldPaths(item, name, depth + 1, out);
    else out.push(name);
  }
  return out;
}

/** Quartile by linear interpolation on sorted numbers. */
function quantile(sorted: number[], q: number): number {
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return Math.round(sorted[low] + (sorted[high] - sorted[low]) * (position - low));
}

/** Present (not undefined) at a dotted path in at least one record. */
function present(records: unknown[], field: ExpectedField): boolean {
  return records.some((record) => pick(record, field) !== undefined);
}

export interface InspectInput {
  data: unknown;
  season: number;
  priorSeason: number;
  /** Last season's feed_ids (null when there's no data to link to). */
  priorFeedIds: ReadonlySet<string> | null;
  adapter: ((raw: unknown) => Record<string, unknown>) | null;
}

export interface InspectResult {
  lines: string[];
  shape: ListShape["kind"];
  /** Expected fields the records don't have (the adapter would need these). */
  missingFields: ExpectedField[];
  ok: boolean;
}

export function inspectList({ data, season, priorSeason, priorFeedIds, adapter }: InspectInput): InspectResult {
  const removed = new Set<string>();
  const shape = prepareRecords(data, adapter, removed);
  const lines: string[] = [`Inspect: a saved player list for ${season} (offline; counts, field names and numbers only).`];

  if (adapter) lines.push("The list adapter is ENABLED (lib/newSeason/listAdapter.ts): records below are adapted.");

  if (shape.kind === "unknown") {
    lines.push(`Top level: neither an array nor an object holding a list of records (found ${shape.detail}).`);
    lines.push(`Subscriber-only field names found (not shown as values): ${removed.size}${removed.size ? ` (${[...removed].sort().join(", ")})` : ""}.`);
    lines.push("Verdict: NOT USABLE. The players command can't read this file; nothing to map until the records are found.");
    return { lines, shape: shape.kind, missingFields: [...EXPECTED_FIELDS], ok: false };
  }

  const records = shape.records.filter(isRecord);
  lines.push(
    shape.kind === "array"
      ? "Top level: an array of records (the 2025/2026 list shape)."
      : `Top level: an object; the players are under the key "${shape.key}".`,
  );
  lines.push(`Players: ${records.length}${shape.records.length !== records.length ? ` (${shape.records.length - records.length} entries aren't records)` : ""}.`);

  // Field names: the first player, then how often each appears.
  lines.push(`First player's fields: ${describeKeys(Object.keys(records[0] ?? {}))}.`);
  const counts = new Map<string, number>();
  for (const record of records) for (const key of Object.keys(record)) counts.set(key, (counts.get(key) ?? 0) + 1);
  const numericKeys = [...counts.keys()].filter((key) => /^\d+$/.test(key)).length;
  lines.push("Fields across players (share of records that have each):");
  for (const [key, count] of [...counts].filter(([key]) => !/^\d+$/.test(key)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) {
    lines.push(`  ${key}: ${pct(count, records.length)}`);
  }
  if (numericKeys > 0) lines.push(`  (${numericKeys} numeric keys not listed)`);

  // The fields the players command keeps.
  const { file, rejected } = buildPlayersListFile(records, { season, fetchedAt: "inspect", source: "inspect" });
  const entries: ListEntry[] = file.players;
  const nullRate = (missing: (p: ListEntry) => boolean) => pct(entries.filter(missing).length, entries.length);
  lines.push(`Usable records (with an id): ${entries.length}${rejected ? `; ${rejected} without a usable id` : ""}.`);
  lines.push("Missing (null) rate:");
  lines.push(`  price: ${nullRate((p) => p.price === null)}`);
  lines.push(`  team: ${nullRate((p) => p.team === null && p.teamId === null)}`);
  lines.push(`  positions: ${nullRate((p) => p.positions === null)}`);
  lines.push(`  feed_id: ${nullRate((p) => p.feedId === null)}`);
  lines.push(`  previous games: ${nullRate((p) => p.previousGames === null)}`);
  lines.push(`  previous average: ${nullRate((p) => p.previousAverage === null)}`);

  // Prices (raw numbers only).
  const prices = entries.map((p) => p.price).filter((price): price is number => price !== null).sort((a, b) => a - b);
  if (prices.length > 0) {
    const min = prices[0];
    lines.push(
      `Prices (${prices.length} priced): min ${min}, Q1 ${quantile(prices, 0.25)}, median ${quantile(prices, 0.5)}, Q3 ${quantile(prices, 0.75)}, max ${prices[prices.length - 1]}; ${prices.filter((p) => p === min).length} at the minimum.`,
    );
  } else {
    lines.push("Prices: none.");
  }

  // Linking to last season.
  if (priorFeedIds && priorFeedIds.size > 0) {
    const linked = entries.filter((p) => p.feedId && priorFeedIds.has(p.feedId)).length;
    lines.push(`Linked to ${priorSeason} by feed_id: ${linked}; new (not in ${priorSeason}): ${entries.length - linked}.`);
  } else {
    lines.push(`Linked to ${priorSeason}: can't tell (no ${priorSeason} data found).`);
  }

  lines.push(`Subscriber-only field names found (removed; names only): ${removed.size}${removed.size ? ` (${[...removed].sort().join(", ")})` : ""}.`);

  // The shape the players command expects.
  const missingFields = EXPECTED_FIELDS.filter((field) => !present(records, field));
  const essential: ExpectedField[] = ["id", "feed_id", "price", "team.abbrev", "positions"];
  const missingEssential = missingFields.filter((field) => essential.includes(field));

  if (missingFields.length > 0) {
    lines.push("");
    lines.push("The records don't match the 2025/2026 list shape. An adapter would need to map these fields:");
    lines.push(`  missing: ${missingFields.join(", ")}`);
    lines.push(`  fields the records do have: ${describeKeys([...new Set(records.slice(0, 50).flatMap((r) => fieldPaths(r)))])}`);
    lines.push("Adapter template (lib/newSeason/listAdapter.ts, LIST_ADAPTER_MAPPING). Fill in each \"?\" from the fields above;");
    lines.push("nothing is guessed. Then set LIST_ADAPTER_ENABLED = true and run inspect again:");
    lines.push("  {");
    for (const field of EXPECTED_FIELDS) {
      lines.push(`    ${JSON.stringify(field)}: ${missingFields.includes(field) ? '"?"' : JSON.stringify(field)},`);
    }
    lines.push("  }");
  }

  // Verdict.
  const problems: string[] = [];
  if (entries.length === 0) problems.push("no usable records");
  if (missingEssential.length > 0) problems.push(`missing ${missingEssential.join(", ")}`);
  const pricedShare = entries.length === 0 ? 0 : prices.length / entries.length;
  if (entries.length > 0 && pricedShare < 0.95) problems.push(`only ${pct(prices.length, entries.length)} priced`);
  if (rejected > 0) problems.push(`${rejected} records without a usable id`);

  const ok = problems.length === 0;
  lines.push("");
  lines.push(
    ok
      ? `Verdict: USABLE. The players command can read this list (it still runs its content checks before writing).`
      : `Verdict: NOT READY: ${problems.join("; ")}.`,
  );

  return { lines, shape: shape.kind, missingFields, ok };
}
