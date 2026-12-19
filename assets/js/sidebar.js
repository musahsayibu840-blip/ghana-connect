/* LOVERS GH shared client sidebar loader and navigation controller.
   This script is intentionally parser-blocking and uses a short same-origin
   include so existing page scripts can safely find sidebar IDs when they run.
   Serve the site over HTTP/HTTPS; file:// pages are not supported. */
(function () {
  "use strict";
  if (window.LoversGHSidebar && window.LoversGHSidebar.mounted) return;

  var currentScript = document.currentScript;
  var scriptUrl = currentScript && currentScript.src
    ? currentScript.src
    : new URL("assets/js/sidebar.js", document.baseURI).href;
  var projectRoot = new URL("../../", scriptUrl);
  window.LOVERS_GH_BASE_URL = projectRoot.href;

  var mount = document.getElementById("clientSidebarMount");
  if (!mount) {
    console.warn("LOVERS GH shared sidebar mount was not found on this page.");
    return;
  }

  var request = new XMLHttpRequest();
  try {
    request.open("GET", new URL("sidebar.html", projectRoot).href, false);
    request.setRequestHeader("Accept", "text/html");
    request.send(null);
    if (request.status < 200 || request.status >= 300) {
      throw new Error("Sidebar component request failed (HTTP " + request.status + ").");
    }
    mount.innerHTML = request.responseText;
  } catch (error) {
    mount.innerHTML = '<div class="client-sidebar-load-error" role="alert">Navigation could not be loaded. Refresh the page or contact support.</div>';
    console.error("LOVERS GH sidebar could not load:", error);
    return;
  }

  var sidebar = document.getElementById("sidebar");
  var overlay = document.getElementById("sidebarOverlay");
  if (!sidebar || !overlay) {
    console.error("LOVERS GH sidebar component is missing required elements.");
    return;
  }

  function activeGroup(file) {
    var map = {
      "dashboard.html":"home", "discover.html":"discover", "discover-profile.html":"discover",
      "create.html":"create", "create-post.html":"create", "status.html":"status",
      "matches.html":"dating", "messages.html":"messages",
      "events.html":"events", "my-tickets.html":"tickets", "manage-events.html":"manage-events",
      "organiser-dashboard.html":"organiser", "communities.html":"communities",
      "community-create.html":"communities", "community-details.html":"communities", "community-post-create.html":"communities",
      "live.html":"live", "live-room.html":"live", "create-live.html":"create-live", "my-live-sessions.html":"my-live",
      "business.html":"business", "business-create.html":"business", "business-dashboard.html":"business", "business-profile.html":"business", "my-businesses.html":"my-businesses",
      "profile.html":"profile", "my-profile.html":"profile", "notifications.html":"notifications",
      "premium.html":"premium", "settings.html":"settings", "support.html":"support", "support-ticket.html":"support", "support-ticket-details.html":"support", "help-centre.html":"help-centre", "help-article.html":"help-centre"
    };
    return map[file] || "";
  }

  var currentFile = decodeURIComponent(location.pathname.split("/").pop() || "index.html");
  var current = activeGroup(currentFile);
  sidebar.querySelectorAll(".sidebar-link[data-nav]").forEach(function (link) {
    var selected = link.getAttribute("data-nav") === current;
    link.classList.toggle("active", selected);
    if (selected) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  function close() {
    sidebar.classList.remove("open");
    overlay.classList.remove("show");
    overlay.setAttribute("aria-hidden", "true");
    document.querySelectorAll("#menuButton, #menuToggle, #menuBtn, #mobileMenu, .menu-button, .menu-toggle, .mobile-menu").forEach(function (button) {
      button.setAttribute("aria-expanded", "false");
    });
  }

  function open() {
    sidebar.classList.add("open");
    overlay.classList.add("show");
    overlay.setAttribute("aria-hidden", "false");
    document.querySelectorAll("#menuButton, #menuToggle, #menuBtn, #mobileMenu, .menu-button, .menu-toggle, .mobile-menu").forEach(function (button) {
      button.setAttribute("aria-expanded", "true");
    });
  }

  // Capture-phase delegation makes the shared controller the one source of
  // mobile navigation behaviour, even on pages that previously had local handlers.
  document.addEventListener("click", function (event) {
    var toggle = event.target.closest("#menuButton, #menuToggle, #menuBtn, #mobileMenu, .menu-button, .menu-toggle, .mobile-menu");
    if (toggle) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (sidebar.classList.contains("open")) close(); else open();
      return;
    }
    if (event.target === overlay || event.target.closest("#sidebarOverlay")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
      return;
    }
    if (event.target.closest("#sidebar .sidebar-link")) close();
  }, true);

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") close();
  }, true);

  window.LoversGHSidebar = {
    mounted: true,
    root: projectRoot.href,
    close: close,
    open: open
  };
})();
