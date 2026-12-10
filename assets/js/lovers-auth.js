(function () {
  "use strict";
  var URL = "https://icmoskjyhldsqcyxhxui.supabase.co";
  var KEY = "sb_publishable_XkxCTZol2qYOWgicCuv8YQ_fjtym_vO";
  if (!window.supabase || !window.supabase.createClient) throw new Error("Supabase JS did not load");
  var client = window.ghanaConnectSupabase || window.supabaseClient;
  if (!client) {
    client = window.supabase.createClient(URL, KEY, {
      auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
    });
  }
  window.ghanaConnectSupabase = client;
  window.supabaseClient = client;
  function verified(user) { return !!(user && (user.phone_confirmed_at || user.email_confirmed_at)); }
  function normalizePhone(value, defaultDial) {
    var raw = String(value || "").trim();
    if (!raw) return null;
    if (raw.charAt(0) === "+") {
      var intl = "+" + raw.slice(1).replace(/\D/g, "");
      return /^\+[1-9]\d{6,14}$/.test(intl) ? intl : null;
    }
    var digits = raw.replace(/\D/g, "");
    if (digits.indexOf("00") === 0) digits = digits.slice(2);
    var dial = String(defaultDial || "+233").replace(/\D/g, "");
    if (digits.indexOf(dial) === 0 && digits.length > dial.length + 6) return "+" + digits;
    if (digits.charAt(0) === "0") digits = digits.slice(1);
    var full = "+" + dial + digits;
    return /^\+[1-9]\d{6,14}$/.test(full) ? full : null;
  }
  async function routeUser(user) {
    if (!user || !verified(user)) { location.replace("login.html"); return; }
    var result = await client.from("profiles")
      .select("id,profile_completed,setup_step")
      .eq("id", user.id).maybeSingle();
    if (result.error) throw result.error;
    var p = result.data;
    if (!p) { location.replace("profile-setup.html"); return; }
    if (p.profile_completed === true) { location.replace("dashboard.html"); return; }
    var step = Number(p.setup_step || 0);
    location.replace(step >= 2 ? "profile-step3.html" : step >= 1 ? "profile-step2.html" : "profile-setup.html");
  }
  window.LoversAuth = { client: client, isVerified: verified, normalizePhone: normalizePhone, routeUser: routeUser };
})();