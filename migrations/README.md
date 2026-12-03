# LOVERS GH database migrations

## Annual Premium price alignment

`20261203000100_update_premium_annual_price_to_27489.sql`

This guarded migration updates the active GHS `premium_yearly` price to 27489 pesewas (GH₵274.89), provided exactly one active GHS price row exists for that plan.

- Review the live plan and price rows first.
- Back up production data according to your normal release process.
- Run only against the intended Supabase project.
- If the expected row count is not exactly one, the migration raises an exception and makes no price update.
- Do not deploy the updated `subscription-api` before this migration is successfully applied and the resulting price is verified.

The migration does not modify monthly pricing, user subscriptions, payment history or user data.

The existing additive subscription helper migration remains under `supabase/migrations/`.
