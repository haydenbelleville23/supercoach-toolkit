/**
 * HTTP security headers for every page (next.config.ts headers()).
 *
 * The Content-Security-Policy is REPORT-ONLY for now: browsers report what
 * it would block (to /api/csp-report, which writes a one-line summary to
 * the Vercel logs, and to the browser console) but block nothing. It allows
 * only what the site loads: its own scripts, styles, fonts, images and
 * requests (/api/live-scores and the same-origin analytics at
 * /_vercel/insights), plus the inline scripts and styles Next.js and
 * Tailwind need. See docs/security-headers.md to promote it to enforcing.
 */

export const CSP_REPORT_PATH = "/api/csp-report";

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  `report-uri ${CSP_REPORT_PATH}`,
  "report-to csp",
].join("; ");

export const PERMISSIONS_POLICY = [
  "camera=()",
  "microphone=()",
  "geolocation=()",
  "payment=()",
  "usb=()",
  "browsing-topics=()",
].join(", ");

/**
 * The headers. The CSP is left out of development builds, where React and
 * hot reloading use eval and would fill the console with reports.
 */
export function securityHeaders({ production }: { production: boolean }): { key: string; value: string }[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    ...(production
      ? [
          { key: "Reporting-Endpoints", value: `csp="${CSP_REPORT_PATH}"` },
          { key: "Content-Security-Policy-Report-Only", value: CONTENT_SECURITY_POLICY },
        ]
      : []),
  ];
}
