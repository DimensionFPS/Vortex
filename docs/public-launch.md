# Opening Vortex registration

Published pages already have public URLs. Registration, discovery and search indexing are separate controls. Explore only shows opted-in published profiles to signed-in members. Public profile pages still request no search indexing.

## Stage the branch

1. Keep the production branch on main. Use a Cloudflare Pages preview of feature/vortex-community with a separate Supabase test project. Verify preview variables point to that project before creating accounts.
2. Starting from the existing Vortex schema through 20261213023000, apply [community](../supabase/migrations/20261225000100_community.sql) and then [public registration](../supabase/migrations/20261225000200_public_registration.sql) once in the Supabase SQL editor or through your migration workflow. The first migration also replaces the two comment functions. Back up the database first.
3. Keep Email auth, the 12-character password minimum, the existing Before User Created hook and the account triggers in place. Check the current password setting in SQL.

```sql
select password_signup_enabled from dimension_private.member_auth_settings where singleton;
```

If false, finish the [password cutover and owner setup](member-preview.md) first. Switching that database setting also affects legacy Discord registration. Establish the owner before opening registration. Keep the Supabase server key private.

4. In Cloudflare Pages use **node scripts/build-preview.mjs** with output **dist**. Keep SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY configured for the build and Functions. Keep SUPABASE_SERVER_KEY as a runtime secret. Check that existing invite registration works with the public flag unset.
5. Create a [Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/) for the exact preview hostname. In the Pages project's [Variables and Secrets](https://developers.cloudflare.com/pages/functions/bindings/) for Preview set TURNSTILE_SITE_KEY to its site key, TURNSTILE_SECRET_KEY as an encrypted secret and VORTEX_PUBLIC_SIGNUP to the string **true**. Redeploy. Use a separate production widget for vrtx.party and any other host that serves sign-up.
6. Verify GET /api/member-credentials returns the public site key only. In a private window visit /sign-up/, complete verification, create an ordinary account, sign out and sign in again. Confirm the member cannot open the owner dashboard. Verify missing and expired challenges fail. Test public profile links in a signed-out browser.
7. Publish two test profiles. In Studio open **Privacy & Explore**. Check unlisted by default, opt in, bookmark, block and unblock. Test reporting a comment and a profile, then use **Moderation queue** under /admin. Blocking restricts interactions and member discovery. It cannot hide public links from a signed-out visitor. A listing suspension does not take down a profile.
8. Before launch, configure request limits for POST /api/member-credentials, check storage limits, review the privacy and terms copy, and plan account recovery. Current logins use internal @vortex.invalid addresses that cannot receive reset emails. The account summary contains saved profile data, socials, comments, community preferences and pending reports. It excludes media files, credentials and provider tokens.

## Release and rollback

After staging succeeds, apply the same migrations to the backed-up production project, merge the reviewed branch into the production branch and deploy with public registration off. Verify invite sign-up and the owner dashboard. Set the three production Turnstile and signup variables as above, redeploy and repeat the sign-up test.

To close registration to non-invited users, set **VORTEX_PUBLIC_SIGNUP=false** and redeploy. Confirm GET /api/member-credentials returns a null siteKey and /sign-up/ requires an invitation. Existing accounts remain. Close registration on any previews connected to production too. Do not remove the database hook or issue a service key to the browser.

A code rollback can leave the additive database tables in place. The new comment checks continue enforcing blocks. Keep moderation access available for pending reports. Do not remove tables containing user decisions or evidence during rollback.
