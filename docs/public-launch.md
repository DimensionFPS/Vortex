# Vortex for friends

Keep registration invite-only. The public registration switch and Turnstile flow have been retired. VORTEX_PUBLIC_SIGNUP has no effect on this version. Published profiles are still visible to anyone with the link. Explore is opt-in for signed-in members.

## Staging first

Use a separate Supabase project for Pages previews. Keep the live production branch unchanged. Take a database backup and check migration history before applying pending files in timestamp order.

- Existing previews through 20261225000200 need [invite and upload limits](../supabase/migrations/20261225000300_invite_only.sql) followed by [moderation](../supabase/migrations/20261225000400_moderation.sql).
- Starting from main through 20261213023000, include the earlier 20261225000100 and 20261225000200 migrations first. Apply all four in sequence with public registration disabled. The third migration drops the obsolete public signup function, including for older builds using that database. No existing invite or account rows are deleted.
- Keep the existing Supabase Email configuration, Before User Created hook, password settings, owner and server credentials. See [member setup](member-preview.md). Use node scripts/build-preview.mjs with output dist. The new signup endpoint requires the third migration. Without it, invite redemption fails closed.
- Keep old Pages previews isolated from live data. Avoid rolling back to the public-signup build. If an application rollback is necessary, use the original invite-only application with the database protections retained.

## Verify the preview

1. From /admin issue one test invite. Check that /sign-up/ requires it and that an invalid or already-used key cannot create an account. Check sign-in and password conversion separately.
2. The server allows ten well-formed signup attempts per network address in a rolling 15 minutes. A missing Cloudflare address uses a shared fallback. The database tracks only a keyed fingerprint and time. Limit excessive requests at the edge as well.
3. Storage caps apply to new uploads by each account, including files uploaded for someone else. Tracks have 20 slots, avatars and covers share 32 slots, and section photos have 48 slots. Existing file-size limits remain. Existing reads and deletes are unaffected. R2 backgrounds keep their separate existing checks. Inspect stale uploads before removing anything, including draft and published references.
4. With two test members, try listing, blocking, reporting and unpublishing. Confirm the dashboard shows the comment writer separately from the page owner. Older reports with no surviving comment have an unknown writer. Resolving a report removes its evidence but keeps the hourly submission limit and duplicate check. Reporters may submit up to five distinct reports per rolling hour.
5. Test Lite mode and Skip intro without autoplay. Manually play a track and switch albums. Keep deployment and public registration on hold until separately requested.
