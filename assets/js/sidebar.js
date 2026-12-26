/* LOVERS GH shared client sidebar loader.
 * This file is intentionally dependency-free and uses the existing page DOM.
 * It mounts the tiny same-origin fragment before page-specific scripts run,
 * preserving their current profile, logout, badge and authentication handlers.
 */
(function () {
  "use strict";
  if (window.__lghSharedSidebarMounted) return;

  var mount = document.getElementById("sidebarMount");
  if (!mount) return;

  var script = document.currentScript;
  var scriptUrl = script && script.src
    ? script.src
    : new URL("assets/js/sidebar.js", document.baseURI).href;
  var appRoot;
  try {
    appRoot = new URL("../../", scriptUrl);
  } catch (error) {
    appRoot = new URL("./", document.baseURI);
  }

  var request = new XMLHttpRequest();
  var sidebarUrl = new URL("sidebar.html", appRoot).href;
  try {
    request.open("GET", sidebarUrl, false);
    request.send(null);
  } catch (error) {
    mount.innerHTML = '<div class="sidebar-load-error" role="status">Navigation could not be loaded. Refresh the page to try again.</div>';
    console.error("LOVERS GH shared sidebar failed to load:", error);
    return;
  }

  if (request.status < 200 || request.status >= 300 || !request.responseText) {
    mount.innerHTML = '<div class="sidebar-load-error" role="status">Navigation could not be loaded. Refresh the page to try again.</div>';
    console.error("LOVERS GH shared sidebar request failed:", request.status, request.statusText);
    return;
  }

  mount.innerHTML = request.responseText;
  var sidebar = document.getElementById("sidebar");
  var overlay = document.getElementById("sidebarOverlay");
  if (!sidebar || !overlay) {
    mount.innerHTML = '<div class="sidebar-load-error" role="status">Navigation could not be prepared. Refresh the page to try again.</div>';
    console.error("LOVERS GH shared sidebar fragment is missing required elements.");
    return;
  }

  // Resolve every relative link against the application root so GitHub Pages
  // project paths (for example /ghana-connect/) work from every client page.
  sidebar.querySelectorAll("a[href]").forEach(function (link) {
    var href = link.getAttribute("href");
    if (!href || href.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(href)) return;
    link.href = new URL(href, appRoot).href;
  });
  sidebar.querySelectorAll("img[src]").forEach(function (image) {
    var src = image.getAttribute("src");
    if (src && !/^(?:data:|https?:|blob:)/i.test(src)) image.src = new URL(src, appRoot).href;
  });

  var fileName = (window.location.pathname.split("/").pop() || "index.html").toLowerCase();
  var activePage = ({
    "discover-profile.html": "discover.html",
    "create-post.html": "create.html",
    "community-post-create.html": "communities.html",
    "community-create.html": "communities.html",
    "community-details.html": "communities.html",
    "business-create.html": "business.html",
    "business-profile.html": "business.html",
    "business-dashboard.html": "business.html",
    "my-businesses.html": "business.html",
    "my-profile.html": "profile.html",
    "support-ticket.html": "support.html",
    "support-ticket-details.html": "support.html",
    "admin-support-ticket.html": "support.html",
    "help-centre.html": "support.html",
    "help-article.html": "support.html",
    "live-room.html": "live.html"
  })[fileName] || fileName;

  sidebar.querySelectorAll("a[data-nav]").forEach(function (link) {
    var active = link.getAttribute("data-nav") === activePage;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (["live.html", "live-room.html", "create-live.html", "my-live-sessions.html"].includes(fileName)) {
    var liveButton = document.getElementById("liveNavToggle");
    var liveGroup = liveButton && liveButton.closest("li");
    if (liveGroup) liveGroup.classList.add("active-section");
    if (fileName !== "live.html") {
      var subLink = sidebar.querySelector('[data-nav="' + fileName + '"]');
      if (subLink) {
        subLink.classList.add("active");
        subLink.setAttribute("aria-current", "page");
      }
    }
  }

  // Admin link: shown only while the database says this account has an active
  // admin role. It grants nothing; the admin pages check access themselves.
  var adminSlot = document.getElementById("adminNavSlot");
  if (adminSlot) {
    adminSlot.replaceChildren();
    adminSlot.hidden = true;

    var showAdminLink = async function (attempt) {
      var client = window.ghanaConnectSupabase;
      if (!client) {
        // The page creates its Supabase client after this file runs.
        if (attempt < 25) setTimeout(function () { showAdminLink(attempt + 1); }, 200);
        return;
      }
      try {
        var session = await client.auth.getSession();
        if (!session.data.session) return;
        var result = await client.rpc("admin_is_authorized");
        if (result.error || !result.data || result.data.authorized !== true) return;

        var link = document.createElement("a");
        link.id = "adminNavItem";
        link.className = "sidebar-link nav-link admin-link";
        link.href = new URL("admin/login.html", appRoot).href;
        link.innerHTML = '<i class="fa-solid fa-shield-halved"></i><span>Admin Control</span>';
        link.addEventListener("click", closeSidebar);
        adminSlot.replaceChildren(link);
        adminSlot.hidden = false;
      } catch (error) {
        console.error("Admin link check failed:", error);
      }
    };
    showAdminLink(0);
  }

  function closeSidebar() {
    sidebar.classList.remove("open");
    overlay.classList.remove("show");
    var toggles = document.querySelectorAll("#menuButton, #menuBtn, #mobileMenu, #menuToggle, #menu");
    toggles.forEach(function (button) { button.setAttribute("aria-expanded", "false"); });
  }

  // Existing page scripts still own their original menu-button bindings.
  // Shared close behaviour is safe to centralise because removing an already
  // closed class is idempotent.
  overlay.addEventListener("click", closeSidebar);
  sidebar.querySelectorAll("a.sidebar-link[href]").forEach(function (link) {
    link.addEventListener("click", closeSidebar);
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeSidebar();
  });

  // Pages that had no live submenu handler receive the shared behaviour here.
  var pagesWithExistingLiveHandler = new Set([
    "create-live.html", "live-room.html", "live.html",
    "my-live-sessions.html", "notifications.html", "settings.html"
  ]);
  var liveToggle = document.getElementById("liveNavToggle");
  var liveSubmenu = document.getElementById("liveNavSubmenu");
  if (liveToggle && liveSubmenu && !pagesWithExistingLiveHandler.has(fileName)) {
    liveToggle.addEventListener("click", function () {
      var expanded = liveToggle.getAttribute("aria-expanded") === "true";
      liveToggle.setAttribute("aria-expanded", String(!expanded));
      liveSubmenu.hidden = expanded;
    });
  }

  window.__lghSharedSidebarMounted = true;
  window.dispatchEvent(new CustomEvent("lgh:sidebar-ready", { detail: { page: fileName } }));
})();
