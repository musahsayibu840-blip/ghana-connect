
import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });

const isValidPhone = (phone: string) =>
  /^\+[1-9]\d{6,14}$/.test(phone);

const isValidOtp = (otp: string) =>
  /^\d{4,10}$/.test(otp);

Deno.serve(async (req) => {
  // Supabase Auth Send SMS Hook accepts POST requests only.
  if (req.method !== "POST") {
    return json({ error: { message: "Method not allowed" } }, 405);
  }

  // Read required configuration.
  const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  const apiKey = Deno.env.get("ARKESEL_API_KEY");
  const sender = Deno.env.get("ARKESEL_SENDER_ID");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (
    !hookSecret ||
    !apiKey ||
    !sender ||
    !supabaseUrl ||
    !serviceRoleKey
  ) {
    console.error("SMS service configuration is incomplete");

    return json({
      error: { message: "SMS service is not configured" },
    }, 500);
  }

  // Reject unexpectedly large requests.
  const contentLength = Number(req.headers.get("content-length") || "0");

  if (contentLength > 20_000) {
    return json({
      error: { message: "Request too large" },
    }, 413);
  }

  const rawBody = await req.text();

  if (new TextEncoder().encode(rawBody).length > 20_000) {
    return json({
      error: { message: "Request too large" },
    }, 413);
  }

  // Verify that the request genuinely came from Supabase Auth.
  let event: {
    user?: {
      phone?: string;
      id?: string;
    };
    sms?: {
      otp?: string;
    };
  };

  try {
    const secret = hookSecret.replace(/^v1,whsec_/, "");

    const verifier = new Webhook(secret);

    event = verifier.verify(
      rawBody,
      Object.fromEntries(req.headers),
    ) as typeof event;
  } catch {
    return json({
      error: { message: "Invalid hook signature" },
    }, 401);
  }

  // Validate the destination and verification code.
  const phone = String(event.user?.phone || "");
  const otp = String(event.sms?.otp || "");

  if (!isValidPhone(phone) || !isValidOtp(otp)) {
    return json({
      error: { message: "Invalid SMS event" },
    }, 400);
  }

  // Hash the phone number. Never store the raw number or OTP
  // in the rate-limit table.
  let phoneHash: string;

  try {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(phone),
    );

    phoneHash = Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    console.error("Phone hashing failed");

    return json({
      error: { message: "SMS protection is temporarily unavailable" },
    }, 503);
  }

  // Check the database rate limit BEFORE contacting Arkesel.
  let claimResponse: Response;

  try {
    claimResponse = await fetch(
      `${supabaseUrl}/rest/v1/rpc/claim_lovers_gh_sms_send`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: serviceRoleKey,
          authorization: `Bearer ${serviceRoleKey}`,
        },
        body: JSON.stringify({
          p_phone_hash: phoneHash,
        }),
        signal: AbortSignal.timeout(8000),
      },
    );
  } catch {
    console.error("SMS rate-limit database request failed");

    return json({
      error: { message: "SMS protection is temporarily unavailable" },
    }, 503);
  }

  if (!claimResponse.ok) {
    console.error("SMS rate-limit database rejected the request");

    return json({
      error: { message: "SMS protection is temporarily unavailable" },
    }, 503);
  }

  let slot: { allowed?: boolean } | null = null;

  try {
    const rows = await claimResponse.json();
    slot = Array.isArray(rows) ? rows[0] : rows;
  } catch {
    console.error("Invalid SMS rate-limit database response");

    return json({
      error: { message: "SMS protection is temporarily unavailable" },
    }, 503);
  }

  // Fail closed: do not send if the database does not explicitly allow it.
  if (slot?.allowed !== true) {
    return json({
      error: {
        message: "SMS limit reached. Please wait before requesting another code.",
      },
    }, 429);
  }

  // Send the OTP through Arkesel.
  const message =
    `Your LOVERS GH verification code is ${otp}. Do not share this code with anyone.`;

  let arkeselResponse: Response;

  try {
    arkeselResponse = await fetch(
      "https://sms.arkesel.com/api/v2/sms/send",
      {
        method: "POST",
        headers: {
          "api-key": apiKey,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sender,
          message,
          recipients: [phone],
        }),
        signal: AbortSignal.timeout(12000),
      },
    );
  } catch {
    // A timeout can mean the provider received the request
    // but did not return a response. Do not automatically retry here.
    console.error("Arkesel SMS request failed or timed out");

    return json({
      error: { message: "SMS delivery could not be confirmed. Please try again later." },
    }, 502);
  }

  let providerResult: { status?: string } | null = null;

  try {
    providerResult = await arkeselResponse.json();
  } catch {
    console.error("Arkesel returned an invalid response");

    return json({
      error: { message: "SMS delivery could not be confirmed" },
    }, 502);
  }

  if (
    !arkeselResponse.ok ||
    providerResult?.status !== "success"
  ) {
    // Do not log provider response bodies, phone numbers or OTPs.
    console.error("Arkesel SMS delivery failed", arkeselResponse.status);

    return json({
      error: { message: "SMS delivery failed. Please try again later." },
    }, 502);
  }

  // Supabase treats an empty HTTP 200 response as successful.
  return new Response(null, { status: 200 });
});
