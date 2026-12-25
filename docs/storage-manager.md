# Storage manager

The branch embeds the manager in /admin. Its separate owner preview builds with `node scripts/build-storage.mjs` into `storage-dist`. Only /api/storage is routed to Pages Functions in that build. Sign in with the existing Vortex owner username and password. The standalone session is held in memory.

Use the project URL and publishable key in SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY and the private MEMBER_BACKGROUNDS R2 binding. No server key is required. Apply 20261225234752_vortex_storage_inventory.sql once. It depends on the owner check, profile schema and Storage metadata from main, independently of the other branch migrations. The shared project already has this migration.

The inventory reads current R2 media bytes, membership, references and Supabase upload totals. Supabase remains the source for music, avatars, album covers and section photos. No Backblaze account or API is required. No automatic migration, copy or deletion occurs on a dashboard refresh.

The R2 policy object _vortex/storage-v1.json is created at first settings save or managed upload. Conditional writes serialize changes and upload reservations. Unfinished reservations expire after 15 minutes. Defaults are 9500 MB per bucket and 300 MB per member with six background slots. Zero pauses a member's new uploads. The budget applies to uploads through the feature branch code only. The existing live application on main and other direct bucket clients do not consume reservations or enforce this budget. R2 operations, other buckets, metadata and monthly billing are outside the meter.

Review checks drafts and published backgrounds. Unknown paths and files younger than 24 hours cannot be removed here. A delete requires owner confirmation, rechecks the stored timestamp and both references and permanently removes that one object from the shared bucket. Avoid concurrent profile edits during removal. Matching ETags are a review hint only.

Run `node scripts/check-storage.mjs` with @electric-sql/pglite available and then `node scripts/build-preview.mjs` and `node scripts/check-studio.cjs` for the browser suite. Tests use fixtures for writes.
