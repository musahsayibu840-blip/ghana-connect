# LOVERS GH shared client sidebar update

This update centralises the existing client navigation. It does not rebuild the
client application, change Supabase authentication, modify database queries, or
change the administrator application.

## What changed

- Added one client navigation source: `sidebar.html`.
- Added shared styling: `assets/css/sidebar.css`.
- Added the lightweight component loader and active-link logic: `assets/js/sidebar.js`.
- Replaced the duplicated client `<aside id="sidebar">` markup on the pages
  that already used it with a small shared mount point.
- Preserved page-specific profile loading, membership queries, message badges,
  sign-out actions, topbars, mobile menu buttons and page functionality.
- Preserved the real `admin/` directory as supplied. The separate
  `admin/sidebar.html` was not changed.
- Changed visible `GHANA CONNECT` headings in the index, login, welcome,
  password recovery, verification and profile-setup pages to `LOVERS GH`.

## Owner-only Admin button

The shared sidebar contains an empty hidden slot. Only `dashboard.html` fills
that slot after checking the authenticated Supabase user's email against the
exact owner address `musahsayibu840@gmail.com` (case-insensitive comparison).
No other client page creates the Admin link. The admin app's own authorization
checks remain unchanged.

## Hosting

Serve the project over HTTP/HTTPS. Do not open pages using `file://` because the
browser blocks loading a shared HTML component from file origins.

The shared component resolves its root from the location of
`assets/js/sidebar.js`, so the existing GitHub Pages project path remains
`https://musahsayibu840-blip.github.io/ghana-connect/`.

## Branding note

Visible text headings were updated. The existing `assets/logo.jpeg` artwork was
left untouched, as requested by the instruction to preserve the existing logo.
That image itself still contains the older printed words; changing the image
artwork would be a separate logo-asset change.

The existing support email address (`support@ghanaconnect.com`) and internal
technical identifiers such as `ghanaConnectSupabase`, `ghana_connect_theme` and
the GitHub repository path were preserved because they are operational values,
not brand headings. The support email was not changed because no replacement
address was provided.

## Validation notes

The refactor connects all 35 pages that originally contained a client sidebar.
The shared sidebar exposes 22 working navigation destinations. The AI Assistant
entry remains present, as requested for this sidebar-only task. The dashboard
creates the Admin link only for the authenticated owner email.

This package was checked for sidebar mount coverage, file links, duplicate IDs,
JavaScript syntax, CSS parsing, and byte-for-byte preservation of all 75 files
inside the existing `admin/` directory. A live browser test against
all Supabase-backed pages was not performed as part of this static refactor.
