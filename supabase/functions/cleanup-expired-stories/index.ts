import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  const expected = Deno.env.get("STORY_CLEANUP_SECRET");
  const supplied = req.headers.get("x-cleanup-secret");
  if (!expected || !supplied || supplied !== expected) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    return new Response("Server configuration is incomplete", { status: 500, headers: corsHeaders });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const now = new Date().toISOString();
  const { data: expired, error: readError } = await admin
    .from("user_stories")
    .select("id, media_path")
    .lte("expires_at", now)
    .limit(500);

  if (readError) {
    console.error("Could not fetch expired stories", readError);
    return new Response("Could not fetch expired stories", { status: 500, headers: corsHeaders });
  }

  let deleted = 0;
  let failed = 0;
  for (const story of expired ?? []) {
    if (story.media_path) {
      const { error: storageError } = await admin.storage.from("story-media").remove([story.media_path]);
      if (storageError) {
        console.error("Could not remove expired story media", story.id, storageError);
        failed++;
        continue;
      }
    }

    const { error: deleteError } = await admin
      .from("user_stories")
      .delete()
      .eq("id", story.id)
      .lte("expires_at", now);

    if (deleteError) {
      console.error("Could not delete expired story record", story.id, deleteError);
      failed++;
    } else {
      deleted++;
    }
  }

  return new Response(JSON.stringify({ scanned: expired?.length ?? 0, deleted, failed }), {
    status: failed ? 207 : 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
