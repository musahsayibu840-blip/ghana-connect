import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "content-type": "application/json", "cache-control": "no-store" },
});
const safeError = (e: unknown) => e instanceof Error ? e.message.slice(0, 500) : "Unexpected server error";
const env = (name: string) => Deno.env.get(name) || "";
const service = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false },
});
function decodeJwtPayload(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1];
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
  } catch { return {}; }
}
async function requireAdmin(req: Request, allowedRoles?: string[]) {
  const authorization = req.headers.get("authorization") || "";
  const token = authorization.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("Authentication required.");
  const db = service();
  const { data: userData, error: userError } = await db.auth.getUser(token);
  if (userError || !userData.user) throw new Error("Administrator session is invalid.");
  const user = userData.user;
  const claims = decodeJwtPayload(token);
  const sessionId = String(claims.session_id || "");
  if (!sessionId) throw new Error("Admin session claim is missing. Sign in again.");
  const { data: roleRow, error: roleError } = await db.from("lovers_gh_admin_roles")
    .select("role,is_active").eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (roleError || !roleRow) throw new Error("Active administrator role required.");
  if (allowedRoles && !allowedRoles.includes(roleRow.role)) throw new Error("Your administrator role cannot perform this action.");
  const { data: sessionRow, error: sessionError } = await db.from("lovers_gh_admin_sessions")
    .select("session_id,last_seen_at,revoked_at").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();
  if (sessionError || !sessionRow || sessionRow.revoked_at) throw new Error("This admin console session has been revoked. Sign in again.");
  const lastSeen = new Date(sessionRow.last_seen_at).getTime();
  if (!Number.isFinite(lastSeen) || Date.now() - lastSeen > 15 * 60 * 1000) throw new Error("Admin console session expired. Sign in again.");
  return { db, user, role: roleRow.role as string, sessionId };
}
async function timedFetch(url: string, init: RequestInit, timeoutMs = 9000) {
  const start = Date.now();
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    const elapsedMs = Date.now() - start;
    const text = await response.text();
    let body: Record<string, unknown> = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 200) }; }
    return { response, body, elapsedMs };
  } catch (e) {
    return { response: null, body: {}, elapsedMs: Date.now() - start, error: safeError(e) };
  }
}
function getBalanceSummary(body: Record<string, unknown>) {
  // Providers have changed their response envelopes over time; extract only known balance-like keys.
  const raw = body.data;
  const data = (Array.isArray(raw) ? (raw[0] || {}) : (raw && typeof raw === "object" ? raw : body)) as Record<string, unknown>;
  const candidate = data.balance ?? data.available_balance ?? data.availableBalance ?? null;
  const currency = data.currency ?? data.currency_code ?? null;
  return { balance: typeof candidate === "number" || typeof candidate === "string" ? candidate : null,
    currency: typeof currency === "string" ? currency : null };
}
async function healthCheck(db: SupabaseClient, role: string, userToken: string) {
  const checks: Record<string, unknown>[] = [];
  const secretPaystack = env("PAYSTACK_SECRET_KEY");
  if (!secretPaystack) checks.push({ name: "Paystack", status: "not_configured", detail: "PAYSTACK_SECRET_KEY is missing." });
  else {
    const r = await timedFetch("https://api.paystack.co/balance", { headers: { authorization: `Bearer ${secretPaystack}`, accept: "application/json" } });
    const success = Boolean(r.response?.ok && (r.body.status === true || r.body.status === "success"));
    const summary = role === "owner" || role === "super_admin" || role === "finance" ? getBalanceSummary(r.body) : { balance: null, currency: null };
    checks.push({ name: "Paystack", status: success ? "healthy" : r.response ? "error" : "unreachable",
      httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs, ...summary,
      detail: success ? "Authenticated balance endpoint responded." : "Provider request did not validate; inspect the secret and provider dashboard." });
  }
  // Confirm the existing subscription Edge Function responds to an authenticated user request.
  const subscriptionApi = await timedFetch(`${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/subscription-api`, {
    method: "POST",
    headers: { apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY") || "sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO", authorization: `Bearer ${userToken}`, "content-type": "application/json" },
    body: JSON.stringify({ action: "get-status" }),
  }, 9000);
  let subscriptionPayload: Record<string, unknown> = {};
  if (subscriptionApi.body && typeof subscriptionApi.body === "object") subscriptionPayload = subscriptionApi.body;
  checks.push({ name: "Subscription API", status: subscriptionApi.response?.ok && subscriptionPayload.success === true ? "healthy" : subscriptionApi.response?.status === 404 ? "not_deployed" : subscriptionApi.response ? "error" : "unreachable",
    httpStatus: subscriptionApi.response?.status ?? null, latencyMs: subscriptionApi.elapsedMs,
    detail: subscriptionApi.response?.ok && subscriptionPayload.success === true ? "Authenticated get-status action returned successfully." : "Subscription Edge Function did not return a successful get-status response. Check deployment, secrets and logs." });

  // A GET request is expected to return 405 for the webhook's POST-only handler.
  // This confirms route reachability without fabricating a webhook event.
  for (const [name, slug] of [
    ["Paystack webhook route", "paystack-webhook"],
    ["Arkesel Auth SMS hook route", "arkesel-send-sms"],
    ["Event payments API", "event-payments"],
    ["LiveKit token API", "livekit-token"],
    ["AI assistant API", "ai-assistant"],
  ]) {
    const route = await timedFetch(`${env("SUPABASE_URL").replace(/\/$/, "")}/functions/v1/${slug}`, { method: "GET", headers: { apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY") || "sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO" } }, 7000);
    const status = route.response?.status ?? null;
    const reachable = status === 405 || status === 401 || status === 400 || (route.response?.ok ?? false);
    checks.push({ name, status: reachable ? "reachable" : status === 404 ? "not_deployed" : route.response ? "error" : "unreachable",
      httpStatus: status, latencyMs: route.elapsedMs,
      detail: reachable ? "Function route responded. Authentication or POST-only behaviour is expected; no business action was triggered." : status === 404 ? "This project archive did not include the function source; deploy the matching function before using its client-side feature." : "Function route did not respond as expected. Check deployment and function logs." });
  }

  const arkeselKey = env("ARKESEL_API_KEY");
  if (!arkeselKey) checks.push({ name: "Arkesel SMS", status: "not_configured", detail: "ARKESEL_API_KEY is missing." });
  else {
    const r = await timedFetch("https://sms.arkesel.com/api/v2/clients/balance-details", { headers: { "api-key": arkeselKey, accept: "application/json" } });
    const statusText = String(r.body.status ?? "").toLowerCase();
    const ok = Boolean(r.response?.ok && !("error" in r.body) && (!statusText || ["success", "true"].includes(statusText)));
    const summary = role === "owner" || role === "super_admin" || role === "finance" ? getBalanceSummary(r.body) : { balance: null, currency: null };
    checks.push({ name: "Arkesel SMS", status: ok ? "healthy" : r.response ? "error" : "unreachable",
      httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs, ...summary,
      senderConfigured: Boolean(env("ARKESEL_SENDER_ID")), detail: ok ? "Authenticated account-balance endpoint responded." : "Provider request failed; inspect the API key and Arkesel account." });
  }
  const liveKitReady = Boolean(env("LIVEKIT_API_KEY") && env("LIVEKIT_API_SECRET") && env("LIVEKIT_URL"));
  checks.push({ name: "LiveKit", status: liveKitReady ? "configured_unverified" : "not_configured",
    detail: liveKitReady ? "Required connection settings are present; this project archive contains no LiveKit health endpoint to verify connectivity." : "One or more LIVEKIT_API_KEY, LIVEKIT_API_SECRET or LIVEKIT_URL secrets are missing." });
  const supabaseStart = Date.now();
  const { count: profileCount, error: profileError } = await db.from("profiles").select("id", { count: "exact", head: true });
  checks.push({ name: "Supabase database", status: profileError ? "error" : "healthy", latencyMs: Date.now() - supabaseStart,
    count: profileError ? null : profileCount, detail: profileError ? profileError.message : "Authenticated service query to profiles succeeded." });
  const storageStart = Date.now();
  const { data: buckets, error: bucketsError } = await db.storage.listBuckets();
  const expected = ["profile-photos", "post-media", "community-media", "event-media", "business-media", "story-media", "support-attachments"];
  const names = (buckets || []).map((b) => b.name);
  checks.push({ name: "Storage", status: bucketsError ? "error" : "healthy", latencyMs: Date.now() - storageStart,
    buckets: expected.map((name) => ({ name, present: names.includes(name) })), detail: bucketsError ? bucketsError.message : `${names.length} storage buckets visible.` });
  const webhookStart = Date.now();
  const { data: webhookRows, error: webhookError } = await db.from("subscription_webhook_events")
    .select("id,created_at,processed,event_type").order("created_at", { ascending: false }).limit(8);
  checks.push({ name: "Paystack webhook records", status: webhookError ? "unavailable" : "healthy", latencyMs: Date.now() - webhookStart,
    recentEvents: webhookError ? null : (webhookRows || []).length,
    pendingProcessing: webhookError ? null : (webhookRows || []).filter((x) => x.processed !== true).length,
    detail: webhookError ? "Webhook table is unavailable or protected from this server query." : "Latest webhook receipt records loaded. This does not simulate an external webhook delivery." });
  checks.push({ name: "Arkesel Auth SMS Hook", status: env("SEND_SMS_HOOK_SECRET") && arkeselKey && env("ARKESEL_SENDER_ID") ? "configured" : "not_configured",
    detail: "Configuration presence only; this diagnostics check does not send an OTP." });
  return { checkedAt: new Date().toISOString(), checks };
}
async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json() as Record<string, unknown>;
    const action = String(body.action || "");
    if (action === "health-check") {
      const auth = await requireAdmin(req, ["owner", "super_admin", "moderator", "support", "finance"]);
      const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
      return json({ success: true, ...(await healthCheck(auth.db, auth.role, token)) });
    }
    if (action === "send-test-sms") {
      const auth = await requireAdmin(req, ["owner", "super_admin"]);
      const phone = String(body.phone || "").trim();
      const message = String(body.message || "LOVERS GH admin test: SMS service is reachable.").trim();
      if (!/^\+[1-9]\d{6,14}$/.test(phone)) return json({ error: "Use an international phone number, for example +233XXXXXXXXX." }, 400);
      if (!message || message.length > 200 || /\b(otp|verification code|password|pin)\b/i.test(message)) return json({ error: "Test message must be 1–200 characters and must not contain authentication codes." }, 400);
      const key = env("ARKESEL_API_KEY"); const sender = env("ARKESEL_SENDER_ID");
      if (!key || !sender) return json({ error: "ARKESEL_API_KEY or ARKESEL_SENDER_ID is not configured." }, 503);
      const r = await timedFetch("https://sms.arkesel.com/api/v2/sms/send", { method: "POST", headers: { "api-key": key, "content-type": "application/json" }, body: JSON.stringify({ sender, message, recipients: [phone] }) }, 12000);
      const status = String(r.body.status || "").toLowerCase();
      const success = Boolean(r.response?.ok && status === "success");
      await auth.db.from("lovers_gh_admin_audit").insert({ actor_id: auth.user.id, action: success ? "arkesel_test_sms_sent" : "arkesel_test_sms_failed", target_label: `••••${phone.slice(-4)}`, details: { http_status: r.response?.status ?? null, latency_ms: r.elapsedMs } });
      return json(success ? { success: true, latencyMs: r.elapsedMs, destination: `••••${phone.slice(-4)}`, message: "Test SMS accepted by Arkesel. Carrier delivery is not guaranteed by the API response." } : { error: "Arkesel did not confirm the test SMS. Check provider status and balance.", httpStatus: r.response?.status ?? null }, success ? 200 : 502);
    }
    if (action === "verify-paystack-payment") {
      const auth = await requireAdmin(req, ["owner", "super_admin", "finance"]);
      const reference = String(body.reference || "").trim();
      if (!reference || reference.length > 120) return json({ error: "Enter a valid Paystack reference." }, 400);
      const { data: payment, error: paymentError } = await auth.db.from("subscription_payments")
        .select("id,user_id,subscription_id,provider,provider_reference,amount_minor,currency,status")
        .eq("provider_reference", reference).eq("provider", "paystack").maybeSingle();
      if (paymentError) throw paymentError;
      if (!payment) return json({ error: "No matching Paystack subscription payment was found." }, 404);
      if (payment.status === "success") return json({ success: true, alreadyProcessed: true, message: "This payment is already marked successful." });
      if (payment.status !== "pending") return json({ error: `Payment is ${payment.status}; only pending payments can be verified.` }, 409);
      const secret = env("PAYSTACK_SECRET_KEY"); if (!secret) return json({ error: "PAYSTACK_SECRET_KEY is not configured on the server." }, 503);
      const r = await timedFetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, { headers: { authorization: `Bearer ${secret}`, accept: "application/json" } }, 12000);
      const data = (r.body.data && typeof r.body.data === "object" ? r.body.data : {}) as Record<string, unknown>;
      if (!r.response?.ok || r.body.status !== true || String(data.status).toLowerCase() !== "success") {
        if (["failed", "abandoned"].includes(String(data.status).toLowerCase())) await auth.db.from("subscription_payments").update({ status: "failed" }).eq("id", payment.id).eq("status", "pending");
        return json({ error: "Paystack has not verified this payment as successful.", providerStatus: data.status ?? null }, 409);
      }
      if (Number(data.amount) !== Number(payment.amount_minor) || String(data.currency).toUpperCase() !== String(payment.currency).toUpperCase()) return json({ error: "Verified amount or currency does not match the pending subscription payment. No activation was performed." }, 409);
      const { data: activation, error: activationError } = await auth.db.rpc("activate_subscription_after_paystack_payment", { p_provider_reference: reference, p_paid_at: String(data.paid_at || new Date().toISOString()) });
      if (activationError) throw activationError;
      await auth.db.from("lovers_gh_admin_audit").insert({ actor_id: auth.user.id, action: "paystack_payment_admin_verified", target_user_id: payment.user_id, target_label: reference, details: { amount_minor: payment.amount_minor, currency: payment.currency } });
      return json({ success: true, activated: true, activation, message: "Paystack verified the amount and currency; the subscription activation RPC completed." });
    }
    if (action === "create-support-attachment-link") {
      const auth = await requireAdmin(req, ["owner", "super_admin", "support"]);
      const ticketId = String(body.ticketId || "");
      const storagePath = String(body.storagePath || "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ticketId) || !storagePath || storagePath.length > 500 || storagePath.startsWith("/") || storagePath.split("/").some((part) => part === ".." || part === "." || !part)) {
        return json({ error: "Invalid support attachment reference." }, 400);
      }
      const { data: attachment, error: attachmentError } = await auth.db.from("support_attachments")
        .select("ticket_id,storage_path,file_name").eq("ticket_id", ticketId).eq("storage_path", storagePath).maybeSingle();
      if (attachmentError) throw attachmentError;
      if (!attachment) return json({ error: "Attachment was not found for this support ticket." }, 404);
      const { data: signed, error: signError } = await auth.db.storage.from("support-attachments").createSignedUrl(attachment.storage_path, 300);
      if (signError || !signed?.signedUrl) throw signError || new Error("Could not create a temporary attachment link.");
      await auth.db.from("lovers_gh_admin_audit").insert({ actor_id: auth.user.id, action: "support_attachment_link_created", target_label: attachment.file_name || "Support attachment", details: { ticket_id: ticketId, expires_in_seconds: 300 } });
      return json({ success: true, signedUrl: signed.signedUrl, fileName: attachment.file_name, expiresInSeconds: 300 });
    }
    if (action === "sync-member-auth-ban") {
      const auth = await requireAdmin(req, ["owner", "super_admin"]);
      const userId = String(body.userId || ""); const status = String(body.status || "");
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(userId)) return json({ error: "Invalid member ID." }, 400);
      if (!["active", "suspended", "banned", "blocked"].includes(status)) return json({ error: "Invalid member status." }, 400);
      const banDuration = status === "active" ? "none" : "876000h";
      const { data, error } = await auth.db.auth.admin.updateUserById(userId, { ban_duration: banDuration });
      if (error) throw error;
      await auth.db.from("lovers_gh_admin_audit").insert({ actor_id: auth.user.id, action: status === "active" ? "member_auth_ban_lifted" : "member_auth_banned", target_user_id: userId, details: { status, ban_duration: banDuration } });
      return json({ success: true, userId: data.user.id, status, note: "This blocks future sign-ins. Existing access tokens may remain usable until expiry unless all relevant RLS policies check profiles.account_status." });
    }
    return json({ error: "Unknown admin API action." }, 400);
  } catch (error) {
    console.error("admin-api request failed", safeError(error));
    return json({ error: safeError(error) }, 400);
  }
}
Deno.serve(handle);
