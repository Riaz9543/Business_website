# StockLedger SaaS backend foundation

This repository currently uses the legacy root-level Firestore collections
(`products`, `sales`, `users`, `settings`, etc.) and does not yet have
verified per-shop isolation. The backend added here is a foundation, not a
claim that the existing app is already safe for public multi-tenant sales.

## Serverless routes

- `GET /api/health` reports whether required server-side configuration exists.
- `POST /api/ai/generate` verifies a Firebase ID token, uses the server-only
  Gemini key, and applies a Firestore transaction-based daily token/request
  reservation. The market research and assistant frontend now call this route.
  Paid limits are granted only from Firebase custom claims
  (`billing_source=whop`, `billing_status=active`, `billing_plan=<tier>`), which
  must be written by a trusted Admin SDK process after Whop membership verification.
- `POST /api/webhooks/whop` verifies the raw Whop webhook signature and stores
  an idempotent event receipt in `whopWebhookInbox`. It intentionally does not
  grant a plan until the exact Whop product/variant IDs and membership lookup
  contract have been configured.

All routes are served by one catch-all Vercel function to avoid multiplying
serverless function count.

## Required Vercel environment variables

Set these in the Vercel project connected to this repository:

- `FIREBASE_SERVICE_ACCOUNT_JSON`: the complete Firebase Admin service-account
  JSON, stored as a server-only secret.
- `GEMINI_API_KEY`: a server-side Gemini API key with appropriate API
  restrictions.
- `WHOP_WEBHOOK_SECRET`: the webhook signing secret beginning with `ws_`.

Do not place these values in frontend JavaScript, Firestore settings, local
storage, Git history, or activity logs. Use separate Preview and Production
values where applicable.

## Important deployment and migration blockers

1. Do not deploy restrictive Firestore rules against the current collections:
   the app's current reads/writes are not scoped by `shopId`, so that would
   break the existing app and may lock out users.
2. Before SaaS launch, add a stable `shopId` to each owner/staff profile and
   every business document, migrate existing records with a reviewed backup,
   update every listener/query/write to scope by `shopId`, and only then deploy
   Firestore rules that validate membership and role.
3. Route quota-sensitive writes (product creation, sale completion, staff
   creation) through trusted server transactions or rules that enforce the
   limits. Browser-only checks are UX guardrails, not security.
4. Configure the Whop product and exact variant IDs for this StockLedger app.
   The currently known Pixforme Whop product is a different product and must
   not be reused as a StockLedger subscription without an explicit decision.
5. The settings UI no longer accepts or writes Gemini keys, and AI calls now use
   the server endpoint. The old `geminiApiKey` field may still exist in the
   Firestore settings document and in older activity-log records. After the
   server key is configured and AI is verified, remove the legacy Firestore field
   and rotate any key that may have been exposed.

## Local checks

Install dependencies with `npm install`. Run the server with Vercel CLI or
deploy a Preview first. Test health, authenticated AI requests, webhook
signature failures, duplicate webhook delivery, and quota concurrency before
production promotion.
