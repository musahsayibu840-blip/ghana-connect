import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, getRequiredEnv, jsonResponse, safeError } from "../_shared/http.ts";
import { paystackRequest } from "../_shared/paystack.ts";

type Plan = { id: string; plan_code: string; plan_name: string; billing_interval: string; is_active: boolean };
type Price = { id: string; plan_id: string; currency: string; amount_minor: number; is_active: boolean };
type PaystackInit = { authorization_url: string; access_code: string; reference: string };
type PaystackVerify = { status: string; reference: string; amount: number; currency: string; paid_at?: string; gateway_response?: string };

function serviceClient(): SupabaseClient {
  return createClient(getRequiredEnv("SUPABASE_URL"), getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function requireUser(req: Request, db: SupabaseClient) {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new Error("Please sign in to manage your subscription.");
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) throw new Error("Your login session is invalid or has expired. Please sign in again.");
  return data.user;
}

async function getCurrentSubscription(db: SupabaseClient, userId: string) {
  const { data: activeRows, error: activeError } = await db
    .from("user_subscriptions")
    .select("id,user_id,plan_id,price_id,status,provider,started_at,current_period_start,current_period_end,cancel_at_period_end,created_at,updated_at")
    .eq("user_id", userId)
    .eq("status", "active")
    .order("current_period_end", { ascending: false, nullsFirst: true })
    .order("updated_at", { ascending: false })
    .limit(20);
  if (activeError) throw activeError;

  const now = Date.now();
  const validActiveRows = (activeRows || []).filter((row) => {
    if (!row.current_period_end) return true;
    const end = new Date(row.current_period_end).getTime();
    return Number.isFinite(end) && end > now;
  });

  // Mark expired active rows as expired so future lookups do not keep
  // reconsidering them.
  const expiredRows = (activeRows || []).filter((row) => {
    if (!row.current_period_end) return false;
    const end = new Date(row.current_period_end).getTime();
    return Number.isFinite(end) && end <= now;
  });
  for (const row of expiredRows) {
    const { error: expireError } = await db
      .from("user_subscriptions")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("user_id", userId)
      .eq("status", "active");
    if (expireError) throw expireError;
  }

  // A non-expiring active row is valid. Otherwise the row with the latest
  // paid-through date wins. Pending/past-due rows never override valid access.
  validActiveRows.sort((a, b) => {
    const aEnd = a.current_period_end ? new Date(a.current_period_end).getTime() : Number.POSITIVE_INFINITY;
    const bEnd = b.current_period_end ? new Date(b.current_period_end).getTime() : Number.POSITIVE_INFINITY;
    if (aEnd !== bEnd) return bEnd - aEnd;
    return new Date(b.updated_at || b.created_at || 0).getTime() -
      new Date(a.updated_at || a.created_at || 0).getTime();
  });

  let data = validActiveRows[0] || null;
  if (!data) {
    const { data: pendingRows, error: pendingError } = await db
      .from("user_subscriptions")
      .select("id,user_id,plan_id,price_id,status,provider,started_at,current_period_start,current_period_end,cancel_at_period_end,created_at,updated_at")
      .eq("user_id", userId)
      .in("status", ["pending", "past_due"])
      .order("updated_at", { ascending: false })
      .limit(1);
    if (pendingError) throw pendingError;
    data = pendingRows?.[0] || null;
  }

  if (!data) return null;

  const { data: plan, error: planError } = await db
    .from("subscription_plans")
    .select("plan_code,plan_name,billing_interval")
    .eq("id", data.plan_id)
    .maybeSingle();
  if (planError) throw planError;

  const periodEnd = data.current_period_end ? new Date(data.current_period_end).getTime() : null;
  const periodIsValid = periodEnd === null || (Number.isFinite(periodEnd) && periodEnd > now);
  return {
    ...data,
    ...(plan || {}),
    premiumActive: data.status === "active" && periodIsValid
  };
}

async function getPlanAndPrice(db: SupabaseClient, planCode: string): Promise<{ plan: Plan; price: Price }> {
  if (!(["premium_monthly", "premium_yearly"] as string[]).includes(planCode)) throw new Error("Choose a valid Premium plan.");
  const { data: plan, error: planError } = await db.from("subscription_plans").select("id,plan_code,plan_name,billing_interval,is_active").eq("plan_code", planCode).eq("is_active", true).single();
  if (planError || !plan) throw new Error("The selected Premium plan is not available.");
  const { data: price, error: priceError } = await db.from("subscription_prices").select("id,plan_id,currency,amount_minor,is_active").eq("plan_id", plan.id).eq("currency", "GHS").eq("is_active", true).single();
  if (priceError || !price) throw new Error("The selected Premium price is not configured.");
  if (Number(price.amount_minor) !== (planCode === "premium_monthly" ? 2499 : 24999)) throw new Error("The configured Premium price does not match the published price. Checkout has been stopped.");
  return { plan: plan as Plan, price: price as Price };
}

async function activateVerifiedPayment(db: SupabaseClient, reference: string, paidAt?: string) {
  const { data, error } = await db.rpc("activate_subscription_after_paystack_payment", {
    p_provider_reference: reference,
    p_paid_at: paidAt || new Date().toISOString(),
  });
  if (error) throw new Error(`Verified payment could not be applied to the subscription: ${error.message}`);
  return data;
}

async function verifyAndActivate(db: SupabaseClient, userId: string, reference: string) {
  if (!reference || reference.length > 120) throw new Error("A valid Paystack payment reference is required.");
  const { data: payment, error: paymentError } = await db.from("subscription_payments")
    .select("id,user_id,subscription_id,provider,provider_reference,amount_minor,currency,status")
    .eq("provider_reference", reference).eq("user_id", userId).maybeSingle();
  if (paymentError) throw paymentError;
  if (!payment || payment.provider !== "paystack") throw new Error("This payment reference does not belong to your account.");
  if (payment.status === "success") return { verified: true, already_processed: true };
  if (payment.status !== "pending") throw new Error("This payment is not awaiting verification.");

  const verified = await paystackRequest<PaystackVerify>(`/transaction/verify/${encodeURIComponent(reference)}`);
  if (String(verified.status).toLowerCase() !== "success") {
    if (["failed", "abandoned"].includes(String(verified.status).toLowerCase())) {
      await db.from("subscription_payments").update({ status: "failed" }).eq("id", payment.id).eq("status", "pending");
    }
    throw new Error("Paystack has not confirmed this payment as successful.");
  }
  if (Number(verified.amount) !== Number(payment.amount_minor)) throw new Error("The amount confirmed by Paystack does not match the expected subscription amount.");
  if (String(verified.currency).toUpperCase() !== String(payment.currency).toUpperCase()) throw new Error("The currency confirmed by Paystack does not match the expected currency.");
  await activateVerifiedPayment(db, reference, verified.paid_at);
  return { verified: true, already_processed: false };
}

async function handleAction(req: Request, db: SupabaseClient, user: { id: string; email?: string }, body: Record<string, unknown>) {
  const action = String(body.action || "");

  if (action === "get-status") {
    const subscription = await getCurrentSubscription(db, user.id);
    return { success: true, subscription };
  }

  if (action === "payment-history") {
    const { data: payments, error } = await db.from("subscription_payments")
      .select("id,subscription_id,provider,provider_reference,amount_minor,currency,status,paid_at,created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    const rows = payments || [];
    const subIds = [...new Set(rows.map((row) => row.subscription_id).filter(Boolean))];
    const planNames = new Map<string, string>();
    if (subIds.length) {
      const { data: subs, error: subError } = await db.from("user_subscriptions").select("id,plan_id").in("id", subIds);
      if (subError) throw subError;
      const planIds = [...new Set((subs || []).map((row) => row.plan_id).filter(Boolean))];
      if (planIds.length) {
        const { data: plans, error: planError } = await db.from("subscription_plans").select("id,plan_name").in("id", planIds);
        if (planError) throw planError;
        const names = new Map<string, string>((plans || []).map((plan): [string, string] => [String(plan.id), String(plan.plan_name)]));
        for (const sub of subs || []) planNames.set(String(sub.id), names.get(String(sub.plan_id)) || "Premium subscription");
      }
    }
    return { success: true, payments: rows.map((row) => ({ ...row, plan_name: planNames.get(row.subscription_id) || "Premium subscription" })) };
  }

  if (action === "initialize-checkout") {
    const planCode = String(body.plan_code || "");
    const callbackUrl = String(body.callback_url || "");
    const { plan, price } = await getPlanAndPrice(db, planCode);
    const origin = req.headers.get("origin");
    const siteUrl = (Deno.env.get("SITE_URL") || "https://musahsayibu840-blip.github.io/ghana-connect").replace(/\/$/, "");
    const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "https://musahsayibu840-blip.github.io,http://localhost:8000,http://127.0.0.1:8000")
      .split(",").map((value) => value.trim()).filter(Boolean);
    const callback = new URL(callbackUrl || `${siteUrl}/premium.html`);
    if (!allowedOrigins.includes(callback.origin) || (origin && !allowedOrigins.includes(origin))) throw new Error("The checkout return URL is not an approved LOVERS GH website origin.");
    if (callback.protocol !== "https:" && callback.hostname !== "localhost" && callback.hostname !== "127.0.0.1") throw new Error("Checkout must return to a secure HTTPS website.");
    if (!user.email) throw new Error("Your account does not have an email address for Paystack checkout.");

    let subscription = await getCurrentSubscription(db, user.id);
    if (subscription?.status === "active") {
      if (subscription.plan_id !== plan.id) throw new Error("To change Premium plans, wait until your current paid period expires. You can renew your current plan before expiry.");
    } else if (subscription?.status === "pending") {
      if (subscription.plan_id !== plan.id) {
        throw new Error("You already have a pending checkout for another plan. Complete or resolve that payment before selecting a different plan.");
      }
    } else {
      const { data, error } = await db.from("user_subscriptions").insert({
        user_id: user.id, plan_id: plan.id, price_id: price.id, provider: "paystack", status: "pending",
      }).select("id,user_id,plan_id,price_id,status").single();
      if (error) throw error;
      subscription = data;
    }

    const reference = `GC_${crypto.randomUUID().replaceAll("-", "")}`;
    const { error: paymentError } = await db.from("subscription_payments").insert({
      subscription_id: subscription.id, user_id: user.id, price_id: price.id, provider: "paystack",
      provider_reference: reference, amount_minor: price.amount_minor, currency: price.currency, status: "pending",
    });
    if (paymentError) throw paymentError;

    try {
      const initialized = await paystackRequest<PaystackInit>("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: user.email, amount: Number(price.amount_minor), currency: price.currency,
          reference, callback_url: callback.toString(),
          metadata: { user_id: user.id, subscription_id: subscription.id, plan_code: plan.plan_code, renewal_mode: "manual" },
        }),
      });
      return { success: true, authorization_url: initialized.authorization_url, reference: initialized.reference };
    } catch (error) {
      // Keep the payment pending: a network timeout can occur after Paystack
      // accepted the initialization request. Verification/webhook decides its fate.
      throw error;
    }
  }

  if (action === "verify-payment") {
    const reference = String(body.reference || "");
    const result = await verifyAndActivate(db, user.id, reference);
    const subscription = await getCurrentSubscription(db, user.id);
    return { success: true, ...result, subscription };
  }

  throw new Error("Unsupported subscription action.");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ success: false, error: "Method not allowed." }, 405);
  try {
    const db = serviceClient();
    const user = await requireUser(req, db);
    const body = await req.json().catch(() => ({}));
    const result = await handleAction(req, db, user, body);
    return jsonResponse(result);
  } catch (error) {
    console.error("subscription-api error:", error);
    return jsonResponse({ success: false, error: safeError(error) }, 400);
  }
});
