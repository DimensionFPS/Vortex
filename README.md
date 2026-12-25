# Vortex

Vortex lets members publish a personalized page with links, media, music and connected accounts. The editor is at /editor, member profiles are at /username and the owner dashboard is at /admin. Inspired by guns.lol.

## Run locally

Use Node 22 or newer. Run **node scripts/build-preview.mjs** from the repository root. The static output goes to **dist**. Without Supabase variables the build includes an isolated demo at /members/editor-demo.html. Use a local static server for that demo. Live account and profile routes require Cloudflare Pages Functions and Supabase.

## Project map

- **members/** contains Studio, profile rendering and the owner dashboard.
- **functions/** contains Cloudflare Pages routes and server-side account integrations.
- **supabase/migrations/** contains ordered PostgreSQL migrations. Keep server credentials outside source and client assets.
- **scripts/** contains the static build and regression tests.

Registration is invite-only. Read the [friends-only deployment notes](docs/public-launch.md) before connecting a branch. The [member setup notes](docs/member-preview.md) cover the original invite and owner setup.

## Check a change

Run the build, then **node scripts/check-studio.cjs** with Edge installed or BROWSER_BIN set to a Chromium executable. Run **node scripts/check-registration.mjs** for mocked account requests. Run **node scripts/check-community.cjs** with @electric-sql/pglite available to Node for isolated SQL tests. No production credentials are needed.

Keep changes on a feature branch. Include mobile and desktop test results, migrations and rollback instructions when proposing changes.
