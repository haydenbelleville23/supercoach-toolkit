import { summariseCspReports } from "@/lib/cspReport";

/**
 * Collects Content-Security-Policy reports (the policy is report-only; see
 * lib/securityHeaders.ts). Each report becomes one short line in the Vercel
 * logs ("CSP report: ..."): the directive, the blocked address and the page
 * path, nothing else about the visitor. Large or malformed bodies are
 * ignored. Always answers 204.
 */
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;

export async function POST(request: Request) {
  const text = await request.text().catch(() => "");
  if (text.length > 0 && text.length <= MAX_BODY_BYTES) {
    for (const line of summariseCspReports(text)) console.warn(`CSP report: ${line}`);
  }
  return new Response(null, { status: 204 });
}
