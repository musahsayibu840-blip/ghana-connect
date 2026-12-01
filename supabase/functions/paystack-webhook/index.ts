import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { getRequiredEnv, jsonResponse } from "../_shared/http.ts";
import { paystackRequest, verifyPaystackSignature } from "../_shared/paystack.ts";

type PaystackVerify = { status: string; reference: string; amount: number; currency: string; paid_at?: string };

Deno.serve(async (req) => {
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  const rawBody = await req.text();
  try {
    const validSignature = await verifyPaystackSignature(rawBody, req.headers.get("x-paystack-signature"));
    if (!validSignature) return jsonResponse({ error: "Invalid Paystack signature." }, 401);

    const event = JSON.parse(rawBody);
    const eventType = String(event?.event || "");
    if (eventType !== "charge.success") return jsonResponse({ received: true, ignored: true });

    const reference = String(event?.data?.reference || "");
    if (!reference) return jsonResponse({ error: "Missing transaction reference." }, 400);

    const db = createClient(getRequiredEnv("SUPABASE_URL"), getRequiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const providerEventId = String(event?.data?.id || reference);
    const { data: existingEvent, error: lookupError } = await db.from("subscription_webhook_events")
      .select("id,processed").eq("provider", "paystack").eq("provider_event_id", providerEventId).maybeSingle();
    if (lookupError) throw lookupError;
    if (existingEvent?.processed) return jsonResponse({ received: true, already_processed: true });

    if (!existingEvent) {
      const { error: insertError } = await db.from("subscription_webhook_events").insert({
        provider: "paystack", provider_event_id: providerEventId, event_type: eventType, payload: event, processed: false,
      });
      if (insertError && !String(insertError.code || "").startsWith("23")) throw insertError;
    }

    const { data: payment, error: paymentError } = await db.from("subscription_payments")
      .select("id,provider,provider_reference,amount_minor,currency,status")
      .eq("provider_reference", reference).maybeSingle();
    if (paymentError) throw paymentError;
    if (!payment || payment.provider !== "paystack") {
      // Acknowledge unrelated Paystack transactions without granting access.
      return jsonResponse({ received: true, ignored: true, reason: "No matching subscription payment." });
    }
    const verified = await paystackRequest<PaystackVerify>(`/transaction/verify/${encodeURIComponent(reference)}`);
    if (String(verified.status).toLowerCase() !== "success") throw new Error("Paystack API has not confirmed a successful transaction.");
    if (Number(verified.amount) !== Number(payment.amount_minor)) throw new Error("Verified amount does not match the subscription payment.");
    if (String(verified.currency).toUpperCase() !== String(payment.currency).toUpperCase()) throw new Error("Verified currency does not match the subscription payment.");
    if (payment.status !== "success") {
      const { error: activateError } = await db.rpc("activate_subscription_after_paystack_payment", {
        p_provider_reference: reference,
        p_paid_at: verified.paid_at || new Date().toISOString(),
      });
      if (activateError) throw activateError;
    }

    const { error: markError } = await db.from("subscription_webhook_events")
      .update({ processed: true, processed_at: new Date().toISOString() })
      .eq("provider", "paystack").eq("provider_event_id", providerEventId);
    if (markError) throw markError;
    return jsonResponse({ received: true, processed: true });
  } catch (error) {
    console.error("paystack-webhook error:", error);
    // Return a non-2xx response so Paystack retries transient processing failures.
    return jsonResponse({ error: error instanceof Error ? error.message : "Webhook processing failed." }, 500);
  }
});
