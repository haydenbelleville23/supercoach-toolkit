/**
 * One short line per CSP violation report, for the logs: the directive, the
 * blocked address (origin and path only) and the page path. Handles both
 * formats browsers send: {"csp-report": {...}} (report-uri) and an array of
 * {type: "csp-violation", body: {...}} (Reporting API). At most 10 lines.
 */
function shortUrl(value: unknown): string {
  if (typeof value !== "string" || value === "") return "-";
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return value.slice(0, 80); // "inline", "eval", "data" ...
  }
}

function pathOf(value: unknown): string {
  if (typeof value !== "string") return "-";
  try {
    return new URL(value).pathname;
  } catch {
    return "-";
  }
}

export function summariseCspReports(text: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }

  const bodies: Record<string, unknown>[] = Array.isArray(parsed)
    ? parsed.map((entry) => (entry as { body?: Record<string, unknown> })?.body).filter((b): b is Record<string, unknown> => !!b)
    : [(parsed as { "csp-report"?: Record<string, unknown> })?.["csp-report"]].filter((b): b is Record<string, unknown> => !!b);

  return bodies.slice(0, 10).map((b) => {
    const directive = b["effective-directive"] ?? b.effectiveDirective ?? b["violated-directive"] ?? "-";
    const blocked = shortUrl(b["blocked-uri"] ?? b.blockedURL);
    const page = pathOf(b["document-uri"] ?? b.documentURL);
    return `${String(directive).slice(0, 40)} blocked ${blocked} on ${page}`;
  });
}
