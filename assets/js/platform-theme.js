(function () {
  "use strict";

  var STORAGE_KEY = "ghana_connect_theme";
  var VALID = ["dark", "light"];

  function normalize(value) {
    return VALID.indexOf(value) !== -1 ? value : "dark";
  }

  function readTheme() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (VALID.indexOf(saved) !== -1) return saved;
    } catch (_) {}
    return "dark";
  }

  function applyTheme(value, persist) {
    var theme = normalize(value);
    var root = document.documentElement;
    if (!root) return theme;

    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "light" ? "#f4f6f8" : "#08090b");

    if (persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, theme); } catch (_) {}
    }

    window.dispatchEvent(new CustomEvent("ghana-connect-theme-change", {
      detail: { theme: theme }
    }));
    return theme;
  }

  // Apply synchronously during head parsing to avoid a dark/light flash.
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

  window.addEventListener("storage", function (event) {
    if (event.key === STORAGE_KEY && event.newValue) {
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
