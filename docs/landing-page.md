# Public landing page

Signed-out visitors who open `/` see the marketing landing page
(`apps/web/src/features/landing`). Signed-in users still get their dashboard at
`/`, and after a sign-out or session expiry `/` returns to `/login`.

## Lead form

The form posts JSON to `POST /api/public/landing-leads` on the same origin, so
the browser never calls a third party and Helmet's `connect-src 'self'` stays as
it is. The API:

- validates name (1–80), phone (9–15 digits), centre name (up to 120) and one of
  the four student-count options; unknown fields are rejected;
- drops submissions that fill the hidden `website` honeypot with a normal 202;
- limits each client to 5 submissions per 15 minutes;
- forwards the lead server-side as form fields `ism`, `telefon`, `markaz`, `soni`
  and `manba=landing` to `LANDING_LEADS_WEBHOOK_URL`, with a 10-second timeout;
- answers 202 on success, 503 `LANDING_LEADS_UNAVAILABLE` when the URL is not
  set, and 502 `LANDING_LEAD_NOT_DELIVERED` when the sheet does not accept it;
- never logs the visitor's name or phone number.

## Setting up the sheet

1. In the Google Sheet, open Extensions → Apps Script and add a `doPost(e)` that
   appends `e.parameter` values to an `Arizalar` tab.
2. Deploy → New deployment → Web app, execute as yourself, access "Anyone".
3. Copy the `https://script.google.com/macros/s/…/exec` URL into Render as
   `LANDING_LEADS_WEBHOOK_URL`, then deploy manually.
4. Submit one test lead from the live page and check that a row appears.

The variable only accepts an HTTPS `script.google.com` URL without a query or
fragment.
