# Vortex

[Vortex](https://vrtx.party) is an invite-only profile builder. Members can put their links, music, photos and verified social accounts on one page, save drafts and publish at `vrtx.party/username`. Anyone with the URL can view a published page. Listing it in Explore is optional and discovery is limited to signed-in members.

![Vortex homepage showing the sample profile and theme controls](docs/home.png)

## Try Studio locally

Use Node.js 22 or newer. Leave `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` unset for the demo. From the repository root, run these commands with Python 3 available for the static server.

```sh
node scripts/build-preview.mjs
python -m http.server 8080 --bind 127.0.0.1 --directory dist
```

Open the [Studio demo](http://127.0.0.1:8080/members/editor-demo.html). Try a preset, edit the display name, and switch between desktop, tablet and phone previews. The demo uses fictional data and keeps publishing disabled. Rebuild after editing source files.

![Studio demo showing profile details, style presets and the live preview](docs/studio.png)

## How it fits together

| Location | Responsibility |
| --- | --- |
| [members](members/) | Studio at `/editor`, profile rendering, music playback and the owner dashboard at `/admin` |
| [functions](functions/) | Cloudflare Pages Functions handle profile routing, invite redemption, social verification and authenticated media requests |
| [supabase/migrations](supabase/migrations/) | PostgreSQL functions and access policies for accounts, drafts, published profiles, moderation and media ownership |
| [scripts](scripts/) | Static builds, demo fixtures and regression checks |

Studio sends new uploads through Pages Functions to private R2 storage. Supabase records ownership and which files a profile references. Older Supabase Storage files keep their original paths. The [storage manager](docs/storage-manager.md) tracks both providers.

## Connected development

Use an isolated Supabase project and a private test bucket. The static demo runs without these services. For connected development, review the [account setup](docs/member-preview.md), [invite and moderation checks](docs/public-launch.md), [social connections](docs/member-social-connections.md) and [media setup](docs/storage-manager.md).

- Build the site with `node scripts/build-preview.mjs` and serve `dist` with Pages Functions. The optional standalone owner dashboard uses `node scripts/build-storage.mjs` and `storage-dist`.
- The browser build receives only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Keep `SUPABASE_SERVER_KEY`, `MEDIA_WRITER` and provider secrets in the appropriate server runtime. Bind the private R2 bucket as `MEMBER_BACKGROUNDS`.
- Check the target database migration history before applying SQL. The hosted project groups several migrations together. Keep registration invite-only.

### Upgrading an existing R2 installation

Before deploying the updated editor, apply [account export](supabase/migrations/20261226094827_vortex_account_export.sql) and then [profile comparison](supabase/migrations/20261226095217_vortex_profile_changes.sql). Both add authenticated functions without rewriting member records. In an isolated project, check that **Widgets → Privacy & Explore** exports only the signed-in member’s data and **Profile → Compare draft and published profile** shows only their saved versions. The JSON export contains private data and media paths, without file contents.

To roll back, restore the previous R2-capable editor first. The two functions can stay in place or be dropped once no clients use them.

## Test and contribute

Run the following checks from the repository root. The browser suite uses Edge on Windows by default. Set `BROWSER_BIN` to another Chromium executable if needed. The last two checks need `@electric-sql/pglite` available to Node, either locally or through `NODE_PATH`.

```sh
node scripts/build-preview.mjs
node scripts/check-studio.cjs
node scripts/check-registration.mjs
node scripts/check-community.cjs
node scripts/check-storage.mjs
```

Open a pull request against `main`. Describe the behavior change, include test results and add desktop and phone screenshots for UI changes. For database changes, document migration order and rollback steps. Leave generated builds, credentials and member data out of commits.

**Pushing to main deploys both production sites automatically.** Verify changes locally before merging.
