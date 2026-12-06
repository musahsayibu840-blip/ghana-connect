(function () {
  "use strict";

  var STORAGE_KEY = "ghana_connect_theme";
  var VALID = ["light", "dark"];
  var DEFAULT_THEME = "light";

  function normalize(value) {
    return VALID.indexOf(value) !== -1 ? value : DEFAULT_THEME;
  }

  function readTheme() {
    try {
      return normalize(localStorage.getItem(STORAGE_KEY));
    } catch (_) {
      return DEFAULT_THEME;
    }
  }

  function updateMeta(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute("content", theme === "light" ? "#f4f6f8" : "#090b0e");
    }
  }

  function applyTheme(value, persist) {
    var theme = normalize(value);
    var root = document.documentElement;
    if (!root) return theme;

    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    updateMeta(theme);

    if (persist !== false) {
      try {
        localStorage.setItem(STORAGE_KEY, theme);
      } catch (_) {}
    }

    updateToggle(theme);
    window.dispatchEvent(new CustomEvent("ghana-connect-theme-change", {
      detail: { theme: theme }
    }));
    return theme;
  }

  function updateToggle(theme) {
    var button = document.getElementById("ghanaConnectThemeToggle");
    if (!button) return;
    var next = theme === "light" ? "dark" : "light";
    var icon = button.querySelector(".gc-theme-icon");
    var label = button.querySelector(".gc-theme-label");
    if (icon) icon.textContent = next === "dark" ? "☾" : "☀";
    if (label) label.textContent = next === "dark" ? "Dark mode" : "Light mode";
    button.setAttribute("aria-label", "Switch to " + next + " mode");
    button.setAttribute("title", "Switch to " + next + " mode");
    button.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
  }

  function installToggle() {
    updateMeta(normalize(document.documentElement.getAttribute("data-theme")));
    if (!document.body || document.getElementById("ghanaConnectThemeToggle")) return;

    var button = document.createElement("button");
    button.type = "button";
    button.id = "ghanaConnectThemeToggle";
    button.className = "gc-theme-toggle";
    button.innerHTML = '<span class="gc-theme-icon" aria-hidden="true">☾</span><span class="gc-theme-label">Dark mode</span>';
    button.addEventListener("click", function () {
      var current = normalize(document.documentElement.getAttribute("data-theme"));
      applyTheme(current === "light" ? "dark" : "light", true);
    });

    var target = document.querySelector(
      ".top-right, .topbar-actions, .header-actions, .top-actions, .account-actions"
    );
    if (target) {
      button.classList.add("gc-theme-in-header");
      target.appendChild(button);
    } else {
      button.classList.add("gc-theme-floating");
      document.body.appendChild(button);
    }

    updateToggle(normalize(document.documentElement.getAttribute("data-theme")));
  }

  // Apply synchronously while the head is being parsed to prevent theme flashes.
  applyTheme(readTheme(), false);

  window.GHANA_CONNECT_THEME = {
    get: function () {
      return normalize(document.documentElement.getAttribute("data-theme"));
    },
    set: function (theme) {
      return applyTheme(theme, true);
    },
    apply: applyTheme
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", installToggle, { once: true });
  } else {
    installToggle();
  }

  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY) {
      applyTheme(event.newValue, false);
    }
  });

  window.addEventListener("ghana-connect-theme-change", function (event) {
    var requested = event && event.detail && event.detail.theme;
    if (requested) {
      var normalized = normalize(requested);
      if (document.documentElement.getAttribute("data-theme") !== normalized) {
        applyTheme(normalized, false);
      }
    }
  });

  /*
   * LOVERS GH shared account identity loader.
   * Uses the existing authenticated client; it never creates another client.
   */
  var accountSyncStarted = false;
  var lastAccountSyncAt = 0;
  var membershipRealtimeChannel = null;
  var accountRealtimeChannel = null;
  var lastMembershipSyncAt = 0;

  function accountInitials(name) {
    var parts = String(name || "Member").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "M";
    return (parts.length > 1
      ? parts[0].charAt(0) + parts[parts.length - 1].charAt(0)
      : parts[0].slice(0, 2)).toUpperCase();
  }

  function setAccountAvatar(element, name, photoUrl) {
    if (!element) return;
    if (element.tagName === "IMG") {
      if (photoUrl) {
        element.src = photoUrl;
        element.alt = name ? name + " profile photo" : "Profile photo";
      } else {
        element.removeAttribute("src");
        element.alt = "Profile initials";
      }
      return;
    }

    element.replaceChildren();
    if (photoUrl) {
      var image = document.createElement("img");
      image.src = photoUrl;
      image.alt = name ? name + " profile photo" : "Profile photo";
      image.loading = "eager";
      image.decoding = "async";
      image.style.width = "100%";
      image.style.height = "100%";
      image.style.objectFit = "cover";
      image.onerror = function () { element.textContent = accountInitials(name); };
      element.appendChild(image);
    } else {
      element.textContent = accountInitials(name);
    }
  }

  async function syncAccountIdentity(client, expectedUserId) {
    if (!client || !document.querySelector("#sidebarAvatar, #headerAvatar, [data-account-avatar]")) return;
    try {
      var authResult = await client.auth.getUser();
      if (authResult && authResult.error) throw authResult.error;
      var user = authResult && authResult.data && authResult.data.user;
      if (!user || (expectedUserId && user.id !== expectedUserId)) return;

      var accountResults = await Promise.all([
        client.from("profiles")
          .select("full_name")
          .eq("id", user.id)
          .maybeSingle(),
        client.from("profile_photos")
          .select("storage_path,position,created_at")
          .eq("user_id", user.id)
          .order("position", { ascending: true })
          .order("created_at", { ascending: true })
          .limit(5)
      ]);
      var profileResult = accountResults[0];
      var photosResult = accountResults[1];

      if (profileResult.error) {
        console.warn("LOVERS GH account name could not be loaded:", profileResult.error.message);
      }

      var metadata = user.user_metadata || {};
      var displayName = (profileResult.data && profileResult.data.full_name) ||
        metadata.full_name || metadata.name || (user.email ? user.email.split("@")[0] : "Member");

      document.querySelectorAll(
        "#sidebarUserName, #headerUserName, [data-account-name], .sidebar-user-name, .topbar-profile-name"
      ).forEach(function (node) { node.textContent = displayName; });

      var photoUrl = null;
      if (photosResult.error) {
        console.warn("LOVERS GH profile photos could not be loaded:", photosResult.error.message);
      } else {
        var photoRows = photosResult.data || [];
        var photo = photoRows.find(function (item) {
          return item && item.storage_path && Number(item.position) === 1;
        }) || photoRows.find(function (item) {
          return item && item.storage_path;
        });
        if (photo) {
          var signedResult = await client.storage.from("profile-photos")
            .createSignedUrl(photo.storage_path, 3600);
          if (!signedResult.error && signedResult.data && signedResult.data.signedUrl) {
            photoUrl = signedResult.data.signedUrl;
          } else if (signedResult.error) {
            console.warn("LOVERS GH profile photo URL could not be created:", signedResult.error.message);
          }
        }
      }

      document.querySelectorAll("#sidebarAvatar, #headerAvatar, [data-account-avatar]")
        .forEach(function (node) { setAccountAvatar(node, displayName, photoUrl); });
      lastAccountSyncAt = Date.now();
    } catch (error) {
      console.warn("LOVERS GH account identity could not be synchronized:", error);
    }
  }

  function setupAccountRealtime(client, userId) {
    if (!client || !userId || typeof client.channel !== "function" || accountRealtimeChannel) return;
    try {
      accountRealtimeChannel = client
        .channel("lovers-gh-account-" + userId)
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "profile_photos",
          filter: "user_id=eq." + userId
        }, function () {
          window.setTimeout(function () { syncAccountIdentity(client, userId); }, 0);
        })
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "profiles",
          filter: "id=eq." + userId
        }, function () {
          window.setTimeout(function () { syncAccountIdentity(client, userId); }, 0);
        })
        .subscribe(function (status) {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            console.info("LOVERS GH account Realtime is unavailable; using refresh fallback.");
          }
        });
    } catch (error) {
      console.info("LOVERS GH account Realtime could not be initialized:", error);
    }
  }

  async function syncMembershipLabels(client, expectedUserId) {
    if (!client || !client.functions) return;
    var hasTargets = document.querySelector(
      "#sidebarUserPlan, #membershipBadge, #membershipPlan, #membershipDescription"
    );
    if (!hasTargets) return;

    try {
      var authResult = await client.auth.getUser();
      if (authResult && authResult.error) throw authResult.error;
      var user = authResult && authResult.data && authResult.data.user;
      if (!user || (expectedUserId && user.id !== expectedUserId)) return;

      var result = await client.functions.invoke("subscription-api", {
        body: { action: "get-status" }
      });
      if (result.error) throw result.error;
      if (!result.data || result.data.success === false) {
        throw new Error((result.data && result.data.error) || "Subscription status unavailable.");
      }

      var active = !!(result.data.subscription && result.data.subscription.premiumActive === true);
      var sidebarLabel = document.getElementById("sidebarUserPlan");
      var badge = document.getElementById("membershipBadge");
      var plan = document.getElementById("membershipPlan");
      var description = document.getElementById("membershipDescription");
      var action = document.getElementById("membershipAction");

      if (sidebarLabel) sidebarLabel.textContent = active ? "Premium member" : "Free member";
      if (badge) {
        badge.textContent = active ? "PREMIUM" : "FREE";
        badge.dataset.plan = active ? "premium" : "free";
        badge.title = active ? "Premium membership active" : "Free membership";
      }
      if (plan) plan.textContent = active ? "Premium" : "Free";
      if (action) action.textContent = active ? "Manage membership" : "Explore Premium";
      if (description) {
        description.textContent = active
          ? "Your Premium membership is active."
          : "You are currently on the Free membership. Explore Premium for platform-wide benefits.";
      }
      lastMembershipSyncAt = Date.now();
    } catch (error) {
      console.warn("LOVERS GH membership refresh could not be verified:", error);
      var sidebarLabelOnError = document.getElementById("sidebarUserPlan");
      var badgeOnError = document.getElementById("membershipBadge");
      var planOnError = document.getElementById("membershipPlan");
      var descriptionOnError = document.getElementById("membershipDescription");
      if (sidebarLabelOnError) sidebarLabelOnError.textContent = "Membership unavailable";
      if (badgeOnError) {
        badgeOnError.textContent = "PLAN UNAVAILABLE";
        badgeOnError.dataset.plan = "error";
        badgeOnError.title = "Could not verify membership status. Refresh to try again.";
      }
      if (planOnError) planOnError.textContent = "Status unavailable";
      if (descriptionOnError) {
        descriptionOnError.textContent = "We could not verify your membership right now. This does not mean your account is Free.";
      }
    }
  }

  function setupMembershipRealtime(client, userId) {
    if (!client || !userId || typeof client.channel !== "function" || membershipRealtimeChannel) return;
    try {
      membershipRealtimeChannel = client
        .channel("lovers-gh-subscription-" + userId)
        .on("postgres_changes", {
          event: "*",
          schema: "public",
          table: "user_subscriptions",
          filter: "user_id=eq." + userId
        }, function () {
          window.setTimeout(function () {
            syncMembershipLabels(client, userId);
          }, 0);
        })
        .subscribe(function (status) {
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            // Focus/visibility refresh remains available if Realtime is not enabled.
            console.info("LOVERS GH subscription Realtime is unavailable; using refresh fallback.");
          }
        });
    } catch (error) {
      console.info("LOVERS GH subscription Realtime could not be initialized:", error);
    }
  }

  function startAccountIdentitySync(client) {
    if (accountSyncStarted || !client || !client.auth) return;
    accountSyncStarted = true;
    syncAccountIdentity(client);
    client.auth.getUser().then(function (result) {
      var user = result && result.data && result.data.user;
      if (user) {
        setupAccountRealtime(client, user.id);
        setupMembershipRealtime(client, user.id);
      }
    }).catch(function (error) {
      console.info("LOVERS GH membership Realtime setup skipped:", error);
    });

    if (typeof client.auth.onAuthStateChange === "function") {
      client.auth.onAuthStateChange(function (event, session) {
        if (event === "SIGNED_OUT") {
          if (membershipRealtimeChannel && typeof client.removeChannel === "function") {
            client.removeChannel(membershipRealtimeChannel);
          }
          if (accountRealtimeChannel && typeof client.removeChannel === "function") {
            client.removeChannel(accountRealtimeChannel);
          }
          membershipRealtimeChannel = null;
          accountRealtimeChannel = null;
          return;
        }
        if (session && session.user &&
            ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].indexOf(event) !== -1) {
          window.setTimeout(function () {
            syncAccountIdentity(client, session.user.id);
            syncMembershipLabels(client, session.user.id);
            setupAccountRealtime(client, session.user.id);
            setupMembershipRealtime(client, session.user.id);
          }, 0);
        }
      });
    }

    window.addEventListener("focus", function () {
      if (Date.now() - lastAccountSyncAt > 30000) syncAccountIdentity(client);
      if (Date.now() - lastMembershipSyncAt > 30000) syncMembershipLabels(client);
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) {
        if (Date.now() - lastAccountSyncAt > 30000) syncAccountIdentity(client);
        if (Date.now() - lastMembershipSyncAt > 30000) syncMembershipLabels(client);
      }
    });
  }

  function waitForSharedSupabaseClient(attempt) {
    if (accountSyncStarted) return;
    var client = window.ghanaConnectSupabase || window.supabaseClient;
    if (client && client.auth) {
      startAccountIdentitySync(client);
    } else if (attempt < 40) {
      window.setTimeout(function () { waitForSharedSupabaseClient(attempt + 1); }, 100);
    }
  }

  function initializeAccountIdentitySync() {
    if (!document.querySelector("#sidebarAvatar, #headerAvatar, [data-account-avatar]")) return;
    waitForSharedSupabaseClient(0);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeAccountIdentitySync, { once: true });
  } else {
    initializeAccountIdentitySync();
  }

})();
