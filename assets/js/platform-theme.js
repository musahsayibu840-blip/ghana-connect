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
})();
