import { describe, expect, it } from "vitest";

import {
  assertPublicUrl,
  CapError,
  createPublicClient,
  StopError,
  USER_AGENT,
} from "@/lib/newSeason/http";
import { playerDetailUrl, playersListUrl } from "@/lib/newSeason/sources";

import { fakeFetch } from "./helpers";

const sleep = async () => {};
const URL_A = playersListUrl(2027);

describe("the public client", () => {
  it.each([401, 403, 429])("stops on HTTP %i at once, with no retry", async (status) => {
    const { fetch, calls } = fakeFetch([[URL_A, { status }]]);
    const client = createPublicClient({ fetch, sleep });

    await expect(client.getJson(URL_A)).rejects.toBeInstanceOf(StopError);
    expect(calls).toHaveLength(1);
  });

  it("sends the downloaders' User-Agent and no auth", async () => {
    const { fetch } = fakeFetch([[URL_A, { status: 200, body: [] }]]);
    await createPublicClient({ fetch, sleep }).getJson(URL_A);
    expect(fetch.mock.calls[0][1].headers).toEqual({ Accept: "application/json", "User-Agent": USER_AGENT });
  });

  it("retries 5xx and network errors up to 4 attempts, waiting 250ms or more between requests", async () => {
    const waits: number[] = [];
    const { fetch, calls } = fakeFetch([[URL_A, (_, n) => (n === 1 ? new Error("reset") : n < 4 ? { status: 503 } : { status: 200, body: [1] })]]);
    const client = createPublicClient({ fetch, sleep: async (ms) => void waits.push(ms) });

    expect((await client.getJson(URL_A)).data).toEqual([1]);
    expect(calls).toHaveLength(4);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(250);
  });

  it("doesn't retry other 4xx, and reports 404 as not found", async () => {
    const missing = playerDetailUrl(2027, 9);
    const { fetch, calls } = fakeFetch([
      [URL_A, { status: 400 }],
      [missing, { status: 404 }],
    ]);
    const client = createPublicClient({ fetch, sleep });

    await expect(client.getJson(URL_A)).rejects.toThrow("HTTP 400");
    expect((await client.getJson(missing)).data).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it("enforces a request cap, retries included", async () => {
    const { fetch, calls } = fakeFetch([[URL_A, { status: 500 }]]);
    const client = createPublicClient({ fetch, sleep, maxRequests: 6 });

    await expect(client.getJson(URL_A)).rejects.toThrow("HTTP 500");
    await expect(client.getJson(URL_A)).rejects.toBeInstanceOf(CapError);
    expect(calls).toHaveLength(6);
  });

  it("refuses subscriber endpoints, subscriber parameters and other hosts", () => {
    expect(() => assertPublicUrl("https://www.supercoach.com.au/2027/api/afl/classic/v1/players-cf")).toThrow(/subscriber/);
    expect(() => assertPublicUrl(`${URL_A}?subid=1`)).toThrow(/never sent/);
    expect(() => assertPublicUrl(`${URL_A}?subkey=1`)).toThrow(/never sent/);
    expect(() => assertPublicUrl("https://example.com/2027/api/afl/classic/v1/players")).toThrow(/Not a public/);
    expect(() => assertPublicUrl(playerDetailUrl(2027, 5))).not.toThrow();
  });
});
