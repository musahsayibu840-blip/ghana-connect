# Database migrations

The additive manual-subscription helper migration is located at:

`supabase/migrations/20261201000100_manual_subscription_functions.sql`

Review it against the live Supabase schema before applying. It creates/replaces helper functions only; it does not reset or delete application data. The `subscription-api` Edge Function expects the existing subscription tables and columns documented in the project's earlier database audit, including `subscription_payments.price_id` and `subscription_webhook_events`.

The migration must be applied to the existing GHANA CONNECT Supabase project, not a new project. Do not run `supabase db reset` against production.

## Stories / Status

The Stories tables and `story-media` bucket were created separately in the existing Supabase project. This source package adds one follow-up migration:

`supabase/migrations/20261204000100_stories_viewer_read_policy.sql`

Apply it in the existing project's SQL Editor to let a signed-in viewer read only their own story-view records. The existing story-owner SELECT policy continues to protect the full viewer list. See `STORIES-SETUP.md` for private media, Edge Function deployment and scheduler setup.
