# Security headers

Every response carries these (set in `next.config.ts` from
`lib/securityHeaders.ts`; `poweredByHeader: false` drops `X-Powered-By`):

| Header | Value | Why |
| --- | --- | --- |
| `X-Content-Type-Options` | `nosniff` | Browsers use the declared content type only. |
| `X-Frame-Options` | `DENY` | No page can be shown inside another site's frame. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Other sites see only the origin, never the path. |
| `Permissions-Policy` | camera, microphone, geolocation, payment, USB and topics all off | The site uses none of them. |
| `Content-Security-Policy-Report-Only` | see below | Reports, blocks nothing (yet). |

## The Content-Security-Policy (report-only)

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'none';
base-uri 'self'; form-action 'self'; object-src 'none'; report-uri /api/csp-report; report-to csp
```

It allows only what the site loads: its own scripts, styles, fonts and
images (fonts are self-hosted by `next/font`; images go through
`/_next/image`), requests to itself (`/api/live-scores` and the analytics at
`/_vercel/insights`), and the inline scripts and styles Next.js and
Tailwind need. It's left out of development (`npm run dev`), where React's
dev tools use `eval`.

Checked on a production build: visiting every page caused no reports.

## Reading violations

- **Vercel logs:** each report becomes one line, `CSP report: <directive>
  blocked <address> on <page path>` (no query strings, nothing else about
  the visitor). In Vercel: Project > Logs, search `CSP report`.
- **Your browser:** open DevTools > Console on the page; report-only
  violations show as `[Report Only] Refused to ...`.

## Making it enforcing

After about a week of production traffic with no `CSP report` lines (or
only ones you understand, such as browser extensions injecting scripts,
which show `chrome-extension://` or `moz-extension://` addresses):

1. In `lib/securityHeaders.ts`, change the header key
   `Content-Security-Policy-Report-Only` to `Content-Security-Policy`
   (keep the report endpoint: enforced violations are still reported).
2. Update `tests/site/securityHeaders.test.ts` to match.
3. Deploy to a preview first, click through every page with DevTools open,
   then merge.

If a new feature needs another source (an embed, an external image), add
it to the right directive (for example `img-src 'self' data: blob:
https://example.com`) in the same change.
