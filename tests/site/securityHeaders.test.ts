import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { POST as cspReport } from "@/app/api/csp-report/route";
import { summariseCspReports } from "@/lib/cspReport";
import { CONTENT_SECURITY_POLICY, securityHeaders } from "@/lib/securityHeaders";

const byKey = (headers: { key: string; value: string }[]) => Object.fromEntries(headers.map((h) => [h.key, h.value]));

describe("security headers", () => {
  it("sets the basic protections everywhere", () => {
    const headers = byKey(securityHeaders({ production: true }));
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
  });

  it("has a report-only CSP allowing only the site itself (plus the inline code Next needs)", () => {
    const headers = byKey(securityHeaders({ production: true }));
    expect(headers["Content-Security-Policy"]).toBeUndefined();
    expect(headers["Content-Security-Policy-Report-Only"]).toBe(CONTENT_SECURITY_POLICY);
    for (const directive of [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "report-uri /api/csp-report",
    ]) {
      expect(CONTENT_SECURITY_POLICY).toContain(directive);
    }
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/https?:\/\/|unsafe-eval/);
  });

  it("leaves the CSP out of development (React's dev tools use eval)", () => {
    expect(byKey(securityHeaders({ production: false }))["Content-Security-Policy-Report-Only"]).toBeUndefined();
  });

  it("are applied by next.config.ts, with X-Powered-By off", () => {
    const config = readFileSync("next.config.ts", "utf8");
    expect(config).toMatch(/poweredByHeader: false/);
    expect(config).toMatch(/headers: securityHeaders\(/);
  });
});

describe("CSP reports", () => {
  it("are summarised in one line each, with no query strings", () => {
    expect(
      summariseCspReports(
        JSON.stringify({
          "csp-report": {
            "document-uri": "https://site.example/cash-cows?q=private",
            "effective-directive": "script-src-elem",
            "blocked-uri": "https://evil.example/x.js?token=abc",
          },
        }),
      ),
    ).toEqual(["script-src-elem blocked https://evil.example/x.js on /cash-cows"]);

    expect(
      summariseCspReports(
        JSON.stringify([{ type: "csp-violation", body: { documentURL: "https://site.example/", effectiveDirective: "style-src", blockedURL: "inline" } }]),
      ),
    ).toEqual(["style-src blocked inline on /"]);

    expect(summariseCspReports("not json")).toEqual([]);
  });

  it("are accepted with 204 and logged; oversized bodies are ignored", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const post = (body: string) => cspReport(new Request("https://site.example/api/csp-report", { method: "POST", body }));

    expect((await post(JSON.stringify({ "csp-report": { "effective-directive": "img-src", "blocked-uri": "data" } }))).status).toBe(204);
    expect(warn).toHaveBeenCalledWith("CSP report: img-src blocked data on -");

    warn.mockClear();
    expect((await post("x".repeat(20_000))).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
