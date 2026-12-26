# Storage manager

## Published snapshots

Apply [the snapshot migration](../supabase/migrations/20261226100825_vortex_profile_snapshots.sql) after the R2 and profile migrations and before deploying either dashboard. The new inventory and background cleanup routes require its functions. Test with a separate project and bucket. Retire older write-capable deployments that do not check snapshot references before enabling snapshots.

Studio → Profile → Published snapshots stores up to 12 named copies per member. Each copy points to the original media, so the files still count against storage limits. Restoring replaces only the saved draft and revokes its private preview link. Publishing is a separate step. Live social connections, awards and comments do not roll back.

For rollback, keep the tables, access policies and snapshot-aware cleanup routes while snapshots exist. Hide the snapshot controls if needed. An older background deletion handler can remove files that only a snapshot references.

The branch embeds the manager in /admin. Its separate owner preview builds with `node scripts/build-storage.mjs` into `storage-dist`. Only /api/storage is routed to Pages Functions in that build. Sign in with the existing Vortex owner username and password. The standalone session is held in memory.

Use the project URL and publishable key in SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY and the private MEMBER_BACKGROUNDS R2 binding. No server key is required. Apply 20261225234752_vortex_storage_inventory.sql once. It depends on the owner check, profile schema and Storage metadata from main, independently of the other branch migrations. The shared project already has this migration.

The inventory reads current R2 media bytes, membership, references and Supabase upload totals. New music, avatars, album covers and section photos use private R2 under media/. Older paths still read from Supabase. No Backblaze account or API is required. No automatic migration, copy or deletion occurs on a dashboard refresh.

The R2 policy object _vortex/storage-v1.json is created at first settings save or managed upload. Conditional writes serialize changes and upload reservations. Unfinished reservations expire after 15 minutes. Defaults are 9500 MB per bucket and 300 MB per member with six background slots. Zero pauses a member's new uploads. The budget applies to uploads through the feature branch code only. The existing live application on main and other direct bucket clients do not consume reservations or enforce this budget. R2 operations, other buckets, metadata and monthly billing are outside the meter.

Review checks drafts and published media. Unknown paths and files younger than 24 hours cannot be removed here. A delete requires owner confirmation, rechecks the stored timestamp and both references and permanently removes that one object from the shared bucket. Avoid concurrent profile edits during removal. Matching ETags are a review hint only.

Run `node scripts/check-storage.mjs` with @electric-sql/pglite available and then `node scripts/build-preview.mjs` and `node scripts/check-studio.cjs` for the browser suite. Tests use fixtures for writes.

## Production media setup

Apply the invite-only community, moderation, R2 registry and profile checks migrations before switching traffic. The shared project records these together. Avoid replaying them or enabling public registration. Keep MEMBER_BACKGROUNDS bound to the existing private bucket. Give each production Pages project its own random 32-byte hex MEDIA_WRITER secret. Register SHA-256 of the UTF-8 secret in dimension_private.vortex_media_writers.fingerprint as bytea, with owner_only true for the standalone manager and false for dimension. Never put this secret in static assets. Redeploy after binding changes.

UUIDv8 filenames select /api/media. The database checks ownership and publication, including disabled albums. Legacy files retain their original names and readers. The track limit is 30 MB and the image limit is 5 MB. Interrupted uploads restart from the beginning. If uploads must pause, set MEDIA_READ_ONLY=true on dimension and redeploy the R2-capable build. This pauses the four new upload paths while preserving reads. After R2 files have been saved, rolling back to a Supabase-only reader would break them. Keep the registry, bindings and reader code when rolling back other changes.
