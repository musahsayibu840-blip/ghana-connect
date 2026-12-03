# LOVERS GH — Security Report

## Findings from supplied source
- The original archive included `Openai API SECRECT CODE.txt`, an artifact that appears to contain a private API credential. It has been excluded from this deliverable.
- Removing the file from this ZIP does not revoke the credential. Revoke/rotate the affected OpenAI API key in the provider dashboard immediately if it is genuine or was ever shared, committed or exposed.
- The frontend includes a Supabase publishable key. A publishable/anon key is expected to be browser-visible; its safety depends on correct RLS and server-side authorization.
- The Edge Function source reads `SUPABASE_SERVICE_ROLE_KEY` and Paystack credentials from server environment variables. Do not place those secrets in frontend code, source archives or Git.
- Existing webhook code verifies the Paystack HMAC signature and independently verifies transaction status, amount and currency before applying subscription activation.
- The shared Edge Function HTTP helper currently returns `Access-Control-Allow-Origin: *`. This is a security-hardening item: replace the wildcard with an explicitly configured origin allowlist and test the real production and local origins before release.
- The subscription API authenticates the caller and checks that the payment reference belongs to that user before manual verification.
- The webhook has a provider-event ledger and avoids reprocessing events already marked processed.

## Not verified
The ZIP does not contain live RLS policies, storage policies, production secrets configuration, database grants, Supabase logs or a live security test environment. Therefore this report does not certify production security.

## Required owner actions
1. Revoke and rotate the exposed OpenAI key.
2. Review Git history and remove secret material from repository history where applicable; history cleanup does not replace key rotation.
3. Verify that the Supabase service-role key and Paystack secret exist only in Supabase Edge Function secrets.
4. Replace wildcard Edge Function CORS with a tested origin allowlist before production release.
5. Audit RLS for every user-owned table and verify that public profile queries expose only approved fields.
6. Audit storage bucket visibility and upload/download policies.
7. Test cross-account access for profiles, messages, community moderation, business ownership, event tickets and payment records.
8. Review Paystack webhook URL, signature secret and callback allowlist before deployment.
9. Never paste private credentials, OTPs or customer data into support chats or project documentation.

## Deployment caution
The updated annual checkout amount is 27489 pesewas. Deploying the new Edge Function before the live annual price row is updated will intentionally cause annual checkout to fail closed.
