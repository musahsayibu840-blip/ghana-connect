# LOVERS GH — Client Application

This folder contains the **client-side LOVERS GH application only**. Administrator pages, administrator scripts, administrator SQL and the administrator API copy have been removed from this client package.

## Brand
- Public brand: **LOVERS GH**
- Tagline: **CONNECT · DATE · BELONG.**
- The technical GitHub Pages repository path remains `ghana-connect` to preserve existing public URLs.
- The Supabase project URL and internal compatibility identifiers remain unchanged.

## Shared sidebar
- `sidebar.html` is the single source of the client navigation markup.
- `assets/css/sidebar.css` contains shared sidebar styling.
- `assets/js/sidebar.js` loads the shared sidebar, sets the active item and handles mobile navigation.
- Client pages that previously embedded a sidebar now mount the shared component.
- Serve the site over HTTP/HTTPS. Opening pages directly using `file://` is not supported because browsers restrict same-origin component loading.

The sidebar loader uses a short same-origin include before page-specific scripts execute so existing pages can continue to use their expected account, avatar, plan and logout elements. This is compatible with the GitHub Pages project subdirectory and with a local HTTP server.

## AI Assistant
The AI Assistant is temporarily disabled in the client application. Its page now displays a temporary-unavailable message, its navigation links and promotional entry points are removed, and its original client page source is preserved as a non-executable text backup under `disabled-features/`. AI tables, records, provider settings and Supabase functions are not removed.

To make the feature visible again in the future, review `assets/js/feature-flags.js`, restore the original page implementation from `disabled-features/ai-assistant.original.html.txt`, and reconnect its navigation only after the feature is approved for reactivation.

## Public deployment
The client package is designed for the existing GitHub Pages project URL:

`https://musahsayibu840-blip.github.io/ghana-connect/`

The Supabase project URL remains:

`https://icmoskjyhldsqcyxhxui.supabase.co`

The subscription Edge Function default checkout return path and example allowed-origin list are aligned to this GitHub Pages deployment. If `SITE_URL` or `ALLOWED_ORIGINS` are already configured as Supabase Function secrets, update those existing values in the Supabase Dashboard to match the production site; do not paste secret keys into client files. The allowed origin is `https://musahsayibu840-blip.github.io` (origin only), while the checkout return URL includes `/ghana-connect`.

Upload the contents of this client folder to the existing GitHub repository without renaming the repository or changing the Supabase project. Existing Supabase client functions required by the client (subscription API, Paystack webhook, Arkesel SMS and story cleanup) are retained.

## Authentication
The existing login, registration, password reset, session persistence and automatic token-refresh setup have been preserved. No new authentication system or service-role key has been introduced.

## Branding audit
- Updated the `index.html` splash heading from the old GHANA CONNECT display to LOVERS GH.
- Updated both welcome-page brand marks and removed the AI Assistant marketing card.
- Replaced `assets/logo.jpeg` with a LOVERS GH wordmark while preserving the existing asset path used across the site.
- Updated client-facing feature copy to Premium Membership only.
- Preserved technical identifiers such as `ghana_connect_theme`, `GHANA_CONNECT_THEME`, `ghanaConnectSupabase`, and the existing repository URL because they are internal compatibility names, not visible brand text.

## Removed administrator-only items
The rebuilt ZIP excludes the `admin/` folder, root-level admin dashboard pages, admin-only SQL migration folder, admin module scripts, admin Edge Function copies, admin-specific config entries, and admin setup documentation that had been copied into the client root.
