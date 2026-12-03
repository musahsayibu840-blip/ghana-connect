(function () {
  "use strict";

  // Keep the legacy storage key and public API name for compatibility.
  var STORAGE_KEY = "ghana_connect_theme";
  var VALID = ["light", "dark", "system"];
  var DEFAULT_THEME = "light";
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

  function normalizePreference(value) {
    return VALID.indexOf(value) !== -1 ? value : DEFAULT_THEME;
  }

  function resolveTheme(preference) {
    var normalized = normalizePreference(preference);
    if (normalized === "system") return media && media.matches ? "dark" : "light";
    return normalized;
  }

  function readPreference() {
    try {
      return normalizePreference(localStorage.getItem(STORAGE_KEY));
    } catch (_) {
      return DEFAULT_THEME;
    }
  }

  function updateMeta(theme) {
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f4f6f8" : "#090b0e");
  }

  function updateToggle(preference, resolved) {
    var button = document.getElementById("ghanaConnectThemeToggle");
    if (!button) return;
    var labels = {
      light: "Light mode",
      dark: "Dark mode",
      system: "System mode"
    };
    var next = preference === "light" ? "dark" : preference === "dark" ? "system" : "light";
    var icon = button.querySelector(".gc-theme-icon");
    var label = button.querySelector(".gc-theme-label");
    if (icon) icon.textContent = preference === "system" ? "◐" : resolved === "light" ? "☾" : "☀";
    if (label) label.textContent = labels[preference];
    button.setAttribute("aria-label", "Appearance: " + labels[preference] + ". Activate to switch to " + labels[next] + ".");
    button.setAttribute("title", "Appearance: " + labels[preference] + ". Next: " + labels[next] + ".");
    button.setAttribute("aria-pressed", preference === "dark" ? "true" : "false");
    button.dataset.preference = preference;
  }

  function applyTheme(value, persist) {
    var preference = normalizePreference(value);
    var theme = resolveTheme(preference);
    var root = document.documentElement;
    if (!root) return theme;

    root.setAttribute("data-theme", theme);
    root.setAttribute("data-theme-preference", preference);
    root.style.colorScheme = theme;
    updateMeta(theme);

    if (persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, preference); } catch (_) {}
    }

    updateToggle(preference, theme);
    window.dispatchEvent(new CustomEvent("ghana-connect-theme-change", {
      detail: { theme: theme, preference: preference }
    }));
    return theme;
  }

  function installToggle() {
    if (!document.body || document.getElementById("ghanaConnectThemeToggle")) return;
    var button = document.createElement("button");
    button.type = "button";
    button.id = "ghanaConnectThemeToggle";
    button.className = "gc-theme-toggle";
    button.innerHTML = '<span class="gc-theme-icon" aria-hidden="true">◐</span><span class="gc-theme-label">System mode</span>';
    button.addEventListener("click", function () {
      var current = readPreference();
      var next = current === "light" ? "dark" : current === "dark" ? "system" : "light";
      applyTheme(next, true);
    });

    var target = document.querySelector(".top-right, .topbar-actions, .header-actions, .top-actions, .account-actions, .topbar-right");
    if (target) {
      button.classList.add("gc-theme-in-header");
      target.appendChild(button);
    } else {
      button.classList.add("gc-theme-floating");
      document.body.appendChild(button);
    }
    updateToggle(readPreference(), resolveTheme(readPreference()));
  }

  applyTheme(readPreference(), false);

  // Keep legacy callers working; get() returns the resolved theme.
  window.GHANA_CONNECT_THEME = {
    get: function () { return resolveTheme(readPreference()); },
    getPreference: function () { return readPreference(); },
    set: function (theme) { return applyTheme(theme, true); },
    apply: applyTheme
  };
  window.LOVERS_GH_THEME = window.GHANA_CONNECT_THEME;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", installToggle, { once: true });
  } else {
    installToggle();
  }

  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY) applyTheme(event.newValue, false);
  });

  if (media) {
    var onSystemChange = function () {
      if (readPreference() === "system") applyTheme("system", false);
    };
    if (media.addEventListener) media.addEventListener("change", onSystemChange);
    else if (media.addListener) media.addListener(onSystemChange);
  }

  window.addEventListener("ghana-connect-theme-change", function (event) {
    var requested = event && event.detail && event.detail.theme;
    if (requested && document.documentElement.getAttribute("data-theme") !== requested) {
      document.documentElement.setAttribute("data-theme", requested === "dark" ? "dark" : "light");
      document.documentElement.style.colorScheme = requested === "dark" ? "dark" : "light";
      updateMeta(requested === "dark" ? "dark" : "light");
    }
  });
})();
