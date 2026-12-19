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
const service = () => {
  const url = env("SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase Edge Function secrets are incomplete. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be available to admin-api.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
};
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
  // Paystack returns an array because one integration may hold more than one currency.
  const raw = body.data;
  const rows = Array.isArray(raw) ? raw : (raw && typeof raw === "object" ? [raw] : []);
  const balances = rows.map((item) => {
    const row = item as Record<string, unknown>;
    return {
      currency: typeof (row.currency ?? row.currency_code) === "string" ? String(row.currency ?? row.currency_code) : null,
      balance: typeof (row.balance ?? row.available_balance ?? row.availableBalance) === "number" || typeof (row.balance ?? row.available_balance ?? row.availableBalance) === "string"
        ? (row.balance ?? row.available_balance ?? row.availableBalance) : null,
    };
  }).filter((x) => x.currency || x.balance !== null);
  const first = balances[0] || { currency: null, balance: null };
  return { balance: first.balance, currency: first.currency, balances };
}

function classifyRoute(status: number | null, error?: string) {
  if (status === 404) return { status: "not_deployed", detail: "This service is not deployed at the expected Supabase function address." };
  if (status === 401 || status === 403) return { status: "degraded", detail: "The service address responds, but its authentication check did not pass. This is not a successful service test." };
  if (status === 405) return { status: "reachable_unverified", detail: "The service address responds but does not accept this safe diagnostic request. Its main operation has not been tested." };
  if (status !== null && status >= 200 && status < 300) return { status: "reachable_unverified", detail: "The service address responds. Its main operation has not been tested." };
  if (status !== null) return { status: "unhealthy", detail: `The service returned HTTP ${status}.` };
  return { status: "unreachable", detail: error || "No response was received." };
}

async function healthCheck(db: SupabaseClient, role: string, userToken: string, incomingApiKey: string) {
  const checks: Record<string, unknown>[] = [];
  const base = env("SUPABASE_URL").replace(/\/$/, "");
  const anonKey = env("SUPABASE_ANON_KEY") || env("SUPABASE_PUBLISHABLE_KEY") || incomingApiKey;
  const canSeeBalances = ["owner", "super_admin", "finance"].includes(role);

  // The fact this action is running is itself a successful check of the admin-api route.
  checks.push({ name: "LOVERS GH Admin API", status: "healthy", httpStatus: 200, latencyMs: 0,
    detail: "The protected admin-api function received this request and verified your administrator access." });

  const jobs: Array<Promise<void>> = [];
  const paystackKey = env("PAYSTACK_SECRET_KEY");
  jobs.push((async () => {
    if (!paystackKey) { checks.push({ name: "Paystack", status: "not_configured", detail: "The Paystack secret key has not been added to Supabase Edge Function secrets." }); return; }
    const r = await timedFetch("https://api.paystack.co/balance", { headers: { authorization: `Bearer ${paystackKey}`, accept: "application/json" } }, 6500);
    const valid = Boolean(r.response?.ok && r.body.status === true && Array.isArray(r.body.data));
    const summary = canSeeBalances ? getBalanceSummary(r.body) : { balance: null, currency: null, balances: [] };
    checks.push({ name: "Paystack", status: valid ? "healthy" : r.response?.status === 401 ? "unhealthy" : r.response ? "degraded" : "unreachable",
      httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs, ...summary,
      detail: valid ? "Paystack accepted the secret key and returned account balances." : r.response?.status === 401 ? "Paystack rejected the secret key. Check whether the correct live or test key is configured." : "Paystack could not confirm the balance request. Check the provider response and secret configuration." });
  })());

  const arkeselKey = env("ARKESEL_API_KEY");
  jobs.push((async () => {
    if (!arkeselKey) { checks.push({ name: "Arkesel SMS", status: "not_configured", detail: "The Arkesel API key has not been added to Supabase Edge Function secrets." }); return; }
    const r = await timedFetch("https://sms.arkesel.com/api/v2/clients/balance-details", { headers: { "api-key": arkeselKey, accept: "application/json" } }, 6500);
    const statusText = String(r.body.status ?? "").toLowerCase();
    const valid = Boolean(r.response?.ok && !("error" in r.body) && (!statusText || ["success", "true"].includes(statusText)));
    const summary = canSeeBalances ? getBalanceSummary(r.body) : { balance: null, currency: null, balances: [] };
    checks.push({ name: "Arkesel SMS", status: valid ? "healthy" : r.response?.status === 401 ? "unhealthy" : r.response ? "degraded" : "unreachable",
      httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs, ...summary,
      senderConfigured: Boolean(env("ARKESEL_SENDER_ID")),
      detail: valid ? "Arkesel accepted the API key and returned account information." : r.response?.status === 401 ? "Arkesel rejected the API key. Check the key in your Arkesel dashboard." : "Arkesel could not confirm the account-balance request." });
  })());

  jobs.push((async () => {
    const start = Date.now();
    const { count, error } = await db.from("profiles").select("id", { count: "exact", head: true });
    checks.push({ name: "Supabase database", status: error ? "unhealthy" : "healthy", httpStatus: error ? null : 200,
      latencyMs: Date.now() - start, count: error ? null : count,
      detail: error ? `Database query failed: ${error.message}` : "The administrator service successfully read the member profile count." });
  })());

  jobs.push((async () => {
    const start = Date.now();
    const { data: buckets, error } = await db.storage.listBuckets();
    const expected = ["profile-photos", "post-media", "community-media", "event-media", "story-media", "support-attachments"];
    const names = (buckets || []).map((b) => b.name);
    const missing = expected.filter((name) => !names.includes(name));
    checks.push({ name: "Supabase Storage", status: error ? "unhealthy" : missing.length ? "degraded" : "healthy",
      httpStatus: error ? null : 200, latencyMs: Date.now() - start,
      buckets: expected.map((name) => ({ name, present: names.includes(name) })),
      detail: error ? `Storage check failed: ${error.message}` : missing.length ? `Some expected storage buckets were not found: ${missing.join(", ")}.` : `${expected.length} expected storage buckets are available.` });
  })());

  jobs.push((async () => {
    const start = Date.now();
    const { data: rows, error } = await db.from("subscription_webhook_events").select("id,created_at,processed,event_type").order("created_at", { ascending: false }).limit(8);
    checks.push({ name: "Paystack webhook records", status: error ? "unavailable" : "healthy", httpStatus: error ? null : 200,
      latencyMs: Date.now() - start, recentEvents: error ? null : (rows || []).length,
      pendingProcessing: error ? null : (rows || []).filter((x) => x.processed !== true).length,
      detail: error ? `Webhook activity could not be read: ${error.message}` : "Recent webhook receipt records were read. This does not simulate an external webhook delivery." });
  })());

  jobs.push((async () => {
    const secretReady = Boolean(env("SEND_SMS_HOOK_SECRET") && arkeselKey && env("ARKESEL_SENDER_ID"));
    checks.push({ name: "Arkesel sign-in SMS hook", status: secretReady ? "configured_unverified" : "not_configured",
      detail: secretReady ? "Required hook settings are present. No OTP or SMS was sent during this check." : "One or more SMS hook settings are missing. No SMS was sent." });
  })());

  jobs.push((async () => {
    const liveKitReady = Boolean(env("LIVEKIT_API_KEY") && env("LIVEKIT_API_SECRET") && env("LIVEKIT_URL"));
    checks.push({ name: "LiveKit", status: liveKitReady ? "configured_unverified" : "not_configured",
      detail: liveKitReady ? "Connection settings are present, but this project package does not include a room-health endpoint. Connectivity is not yet verified." : "Add LIVEKIT_API_KEY, LIVEKIT_API_SECRET and LIVEKIT_URL to Supabase Edge Function secrets." });
  })());

  if (base && anonKey) {
    jobs.push((async () => {
      const r = await timedFetch(`${base}/functions/v1/subscription-api`, {
        method: "POST", headers: { apikey: anonKey, authorization: `Bearer ${userToken}`, "content-type": "application/json" },
        body: JSON.stringify({ action: "get-status" }),
      }, 6500);
      const ok = Boolean(r.response?.ok && !r.body.error && r.body.success !== false);
      checks.push({ name: "Premium subscription service", status: ok ? "healthy" : r.response?.status === 404 ? "not_deployed" : r.response?.status === 401 || r.response?.status === 403 ? "degraded" : r.response ? "unhealthy" : "unreachable",
        httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs,
        detail: ok ? "The subscription service accepted an authenticated read-only status request." : r.response?.status === 404 ? "The subscription service is not deployed." : "The subscription service did not complete its safe status request." });
    })());
  } else checks.push({ name: "Premium subscription service", status: "not_configured", detail: "The Supabase project URL or public API key is not available to the admin-api function." });

  // These POST-only routes are probed with GET. A 405 means the route is present,
  // not that the underlying integration has passed a full functional test. Show amber, never green.
  const routeTargets = [
    ["Paystack payment webhook", "paystack-webhook"],
    ["Arkesel sign-in SMS hook", "arkesel-send-sms"],
    ["Event payment service", "event-payments"],
    ["Live room token service", "livekit-token"],
    ["AI assistant service", "ai-assistant"],
  ];
  for (const [name, slug] of routeTargets) {
    jobs.push((async () => {
      if (!base || !anonKey) { checks.push({ name, status: "not_configured", detail: "The Supabase function address or public API key is not available." }); return; }
      const r = await timedFetch(`${base}/functions/v1/${slug}`, { method: "GET", headers: { apikey: anonKey, authorization: `Bearer ${userToken}` } }, 4500);
      const result = classifyRoute(r.response?.status ?? null, r.error);
      checks.push({ name, status: result.status, httpStatus: r.response?.status ?? null, latencyMs: r.elapsedMs, detail: result.detail });
    })());
  }

  await Promise.all(jobs);
  const order = ["LOVERS GH Admin API", "Supabase database", "Supabase Storage", "Paystack", "Paystack payment webhook", "Paystack webhook records", "Arkesel SMS", "Arkesel sign-in SMS hook", "LiveKit", "AI assistant service", "Event payment service", "Premium subscription service"];
  checks.sort((a, b) => order.indexOf(String(a.name)) - order.indexOf(String(b.name)));
  return { success: true, checkedAt: new Date().toISOString(), checks };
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
      return json(await healthCheck(auth.db, auth.role, token, req.headers.get("apikey") || ""));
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
    const message = safeError(error);
    console.error("admin-api request failed", message);
    const lower = message.toLowerCase();
    const status = /authentication required|session is invalid|session claim is missing|session has been revoked|session expired/.test(lower) ? 401
      : /role required|cannot perform this action|access denied|permission/.test(lower) ? 403
      : /not configured|secrets are incomplete/.test(lower) ? 503
      : /invalid|must be|enter a valid|unknown admin api action/.test(lower) ? 400 : 500;
    return json({ error: message, code: status === 401 ? "ADMIN_AUTH_REQUIRED" : status === 403 ? "ADMIN_PERMISSION_DENIED" : status === 503 ? "ADMIN_SERVICE_NOT_CONFIGURED" : "ADMIN_API_ERROR" }, status);
  }
}
Deno.serve(handle);
