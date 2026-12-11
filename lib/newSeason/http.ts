/**
 * The new-season pipeline's only way to the network: public AFL SuperCoach
 * endpoints, one request at a time, the same User-Agent and delays as the
 * existing downloaders. No login, cookies, keys or subscriber parameters.
 *
 * - 401, 403 or 429: the whole run stops (StopError). Never retried or
 *   worked around.
 * - 404: reported as not found (no retry).
 * - Network errors and 5xx: up to 4 attempts with backoff.
 * - A request cap (CapError) for commands with a fixed budget, e.g. probe.
 */

export const USER_AGENT = "Mozilla/5.0 SuperCoach-Toolkit-Data-Importer/1.0";
export const REQUEST_DELAY_MS = 250;
export const MAX_ATTEMPTS = 4;

/** These mean "not allowed" or "slow down". */
export const STOP_STATUSES: ReadonlySet<number> = new Set([401, 403, 429]);

export class StopError extends Error {
  status: number;
  url: string;

  constructor(status: number, url: string) {
    super(`HTTP ${status} from ${stripQuery(url)}`);
    this.name = "StopError";
    this.status = status;
    this.url = url;
  }
}

export class CapError extends Error {
  constructor(cap: number) {
    super(`Request cap reached (${cap}); no more requests are made.`);
    this.name = "CapError";
  }
}

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{ status: number; ok: boolean; json(): Promise<unknown> }>;

export interface HttpResult {
  url: string;
  status: number;
  /** Parsed body, or null for a 404. */
  data: unknown;
}

export interface PublicClient {
  getJson(url: string): Promise<HttpResult>;
  /** Requests actually sent, retries included. */
  readonly requestCount: number;
  /** Every request sent, in order, with its status (null for a network error). */
  readonly log: { url: string; status: number | null }[];
}

export function stripQuery(url: string): string {
  return url.replace(/\?.*$/, "");
}

/** Refuses any URL that isn't a public AFL SuperCoach API path or carries a subscriber-style parameter. */
export function assertPublicUrl(url: string): void {
  const parsed = new URL(url);
  if (parsed.origin !== "https://www.supercoach.com.au" || !/^\/\d{4}\/api\/afl\/classic\/v1\//.test(parsed.pathname)) {
    throw new Error(`Not a public AFL SuperCoach API URL: ${stripQuery(url)}`);
  }
  if (/players-cf/.test(parsed.pathname)) {
    throw new Error("players-cf is subscriber data and is never requested.");
  }
  for (const key of parsed.searchParams.keys()) {
    if (/^(subid|subkey|xredir|token|access_token|key|auth)$/i.test(key)) {
      throw new Error(`Subscriber or auth parameter "${key}" is never sent.`);
    }
  }
}

export function createPublicClient({
  fetch,
  sleep,
  delayMs = REQUEST_DELAY_MS,
  maxAttempts = MAX_ATTEMPTS,
  maxRequests = Infinity,
}: {
  fetch: FetchLike;
  sleep: (ms: number) => Promise<void>;
  delayMs?: number;
  maxAttempts?: number;
  maxRequests?: number;
}): PublicClient {
  const log: { url: string; status: number | null }[] = [];

  async function getJson(url: string): Promise<HttpResult> {
    assertPublicUrl(url);

    for (let attempt = 1; ; attempt += 1) {
      if (log.length >= maxRequests) throw new CapError(maxRequests);

      let status: number | null = null;

      try {
        const response = await fetch(url, {
          headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        });
        status = response.status;
        log.push({ url, status });

        if (STOP_STATUSES.has(status)) throw new StopError(status, url);
        if (status === 404) return { url, status, data: null };
        if (!response.ok) {
          const error = new Error(`HTTP ${status} from ${stripQuery(url)}`);
          // Other 4xx are not retried; 5xx are.
          if (status < 500) throw Object.assign(error, { final: true });
          throw error;
        }

        return { url, status, data: await response.json() };
      } catch (error) {
        if (status === null) log.push({ url, status: null });
        if (error instanceof StopError || error instanceof CapError) throw error;
        if ((error as { final?: boolean }).final || attempt >= maxAttempts) throw error;
        await sleep(delayMs * 2 ** attempt);
      } finally {
        await sleep(delayMs);
      }
    }
  }

  return {
    getJson,
    get requestCount() {
      return log.length;
    },
    log,
  };
}
