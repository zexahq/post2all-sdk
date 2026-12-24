# post2all CLI

Official command-line client for the post2all REST API.

## Install and authenticate

```bash
pnpm add -g @post2all/cli
post2all config set-key   # prompts for the key; or: printf '%s' "$KEY" | post2all config set-key -
post2all config whoami
```

`post2all config set-key <key>` still works, but passing the key on the command line stores it in shell history; prefer stdin or the `POST2ALL_API_KEY` environment variable. The config file is written with `0600` permissions inside a `0700` directory.

Credentials are resolved in this order: `--api-key`, `POST2ALL_API_KEY`, then `~/.config/post2all/config.json`.

Check the installed version with `post2all --version`. On interactive commands, the CLI checks npm for a newer release at most once every 24 hours and prints an update command when one is available. It never auto-installs updates, skips checks for `--json`/non-interactive usage, and can be disabled with `POST2ALL_DISABLE_UPDATE_CHECK=1`.

## Profiles

Business and Agency workspaces can organize accounts and posts into optional Profiles. Business supports 2 profiles; Agency supports up to 10 profiles.

```bash
post2all profile list
post2all profile create "Acme" --external-id customer_123
post2all profile get prof_123 --json
post2all profile update prof_123 --name "Acme Inc."
post2all profile delete prof_123
```

Use a named profile as the organization/filtering context for account/post commands with the global option:

```bash
post2all --profile-id prof_123 accounts --json
post2all --profile-id prof_123 posts --json
```

Assign an existing account to a profile or clear its profile assignment. Moving it changes where the account appears in profile-filtered lists; existing posts keep their target relationship:

```bash
post2all account profile acc_123 prof_123
post2all account profile acc_123 --clear
```

## Discover accounts

```bash
post2all constraints <accountId...> --json
post2all accounts --json
post2all account publishing-options acc_discord_123 --json
post2all account publishing-options acc_instagram --audio-search lofi
post2all account publishing-options acc_instagram --audio-search --audio-type original_sound
```

Call `constraints` once before composing to load every platform limit and connected-account text override. Use the returned account ID and platform when constructing targets. Per-account publishing options are only needed for dynamic choices such as Discord channels and TikTok privacy levels, or for lookups such as Instagram Reel audio: `--audio-search [query]` lists tracks (trending without a query) for accounts connected through Facebook, and the returned `reelAudioId` goes in the target settings of a single-video Reel. The same accounts accept an optional `locationId` (the digits-only ID of a Facebook Page with an address) on an Instagram image post, Reel, or carousel; there is no location search, so set it only when the ID is known.

Treat publishing options as the source of truth for text, media, and field constraints. Limits can be account-specific—for example, X paid tiers receive a different text limit. Do not pass `--type`. Composition is inferred from attached media; mixed image/video is allowed only when platform `media.allowMixedMedia` is true. When `capability.media.altText` is present, use `--media` to set optional alt text on each media item. X intentionally does not expose that capability. When `capability.media.userTags` is present (Instagram posts and Reels), `--media` items may also tag people, for example `[{"id":"media_123","userTags":[{"username":"natgeo","x":0.32,"y":0.61}]}]`. Photo tags need `x` and `y` (0–1 fractions of the original image); video tags take the username only; up to 20 per post.

Mastodon settings are `caption`, `mastodonVisibility` (`public`, `unlisted` for quiet public, or `private` for followers only; defaults to `public`), `contentWarning`, and `sensitive` (blurs attached media; image and video posts only). Each server sets its own character limit (500 by default, which the schema reports per account in `capability.text.maxLength`); links count as 23 characters and the content warning counts toward the limit. Attach up to 4 images (8 MB each) or 1 video (40 MB); images and video cannot be mixed. Published-post deletion is available for Mastodon targets.

Slack settings are `caption`, `channelId` (required; pick it from the `destinations` returned by `post2all account publishing-options <accountId>`), and `unfurlLinks` (defaults to `true`). Messages hold up to 4,000 characters and up to 10 files uploaded natively to the workspace (images up to 20 MB, videos up to 200 MB, mixed freely). Public channels post right away; invite the post2all app to a private channel first. Published-post deletion is available for Slack targets.

```bash
post2all post create \
  --content "Release notes are up: https://example.com/changelog" \
  --targets '[{"platform":"mastodon","accountId":"acc_mastodon_123","settings":{"mastodonVisibility":"unlisted","contentWarning":"Release notes","sensitive":false}}]' \
  --delivery now
```

TikTok requires post2all-managed media (`capability.media.requiresManagedMedia`): run `post2all media upload` (file or `--url`) and attach the returned `id`; direct `url` media is rejected for TikTok targets.

## Connect and manage accounts

List the connection methods currently available to your workspace:

```bash
post2all account platforms
```

Start an OAuth connection:

```bash
post2all account connect instagram \
  --redirect-url https://app.example.com/settings/social/complete
```

The CLI prints the provider authorization URL and a connection ID. Open the URL in the end user's browser. The user signs in directly with the social provider and does **not** need a post2all account or login session.

Check the authoritative result with:

```bash
post2all account connection <connectionId>
```

Other lifecycle commands:

```bash
post2all account get <accountId> --json
post2all account reconnect <accountId> --redirect-url https://app.example.com/settings/social/complete
post2all account disconnect <accountId>
```

Telegram prints a bot username and short-lived connection code instead of an OAuth URL. Wircle uses `--api-key` and `--profile-handle`.

Instagram offers two sign-in methods. The default signs the user in with Instagram and connects one professional account. `--connection-method facebook_login` signs the user in with Facebook and connects every eligible Instagram professional account linked to the Facebook Pages they manage, which is also what unlocks Reel audio. Reconnects keep the account's existing method.

```bash
post2all account connect instagram \
  --connection-method facebook_login \
  --redirect-url https://app.example.com/settings/social/complete
```

Mastodon accounts live on independent servers, so pass the account handle (or just the server, such as `mastodon.social`) with `--handle`. The same flag works with `account reconnect`:

```bash
post2all account connect mastodon \
  --handle you@mastodon.social \
  --redirect-url https://app.example.com/settings/social/complete
```

For automation, add `--json` and keep the post2all API key on the trusted backend/CLI host rather than exposing it to browser code.

## Analytics

Read account-level analytics:

```bash
post2all account analytics acc_instagram_123 --json
post2all account analytics acc_instagram_123 \
  --start-date 2026-08-01 \
  --end-date 2026-08-31
```

Without dates, post2all uses the latest 30 inclusive UTC days; the maximum range is 90 days. Add `--refresh` only when you need fresh provider data instead of cached analytics.

Compare provider-wide posts:

```bash
post2all account analytics-posts acc_instagram_123 \
  --sort-by views \
  --sort-direction desc \
  --limit 20
```

Results can include content published directly on the provider. `origin=external` means the provider post was not matched to a post2all post.

Read per-target analytics for a post2all post:

```bash
post2all post analytics post_abc --json
```

Check `analyticsStatus` for each target; an empty metrics list can mean unavailable/no-data/reconnect-required rather than zero engagement.

## Create posts

The CLI accepts the same target structure as the REST API:

```bash
post2all post create \
  --content "New release shipping today 🚀" \
  --targets '[
    {
      "platform": "discord",
      "accountId": "acc_discord_123",
      "settings": {
        "channelId": "1234567890",
        "autoCrosspost": true
      }
    },
    {
      "platform": "threads",
      "accountId": "acc_threads_123",
      "settings": {
        "caption": "A shorter Threads version",
        "topicTag": "buildinpublic"
      }
    }
  ]' \
  --delivery now
```

Save an incomplete draft without any targets:

```bash
post2all post create \
  --content "Work in progress" \
  --delivery draft
```

Schedule a post using a timezone-aware ISO timestamp:

```bash
post2all post create \
  --content "Scheduled update" \
  --targets '[{"platform":"linkedin","accountId":"acc_linkedin_123","settings":{}}]' \
  --delivery scheduled \
  --scheduled-at "2026-07-20T09:00:00+05:30"
```

No delivery flag means `draft`. Immediate publishing is always explicit with `--delivery now`.

Add a first comment on X, Instagram, Facebook, Threads, Bluesky, or Wircle targets with `settings.firstComment` and an optional `settings.firstCommentDelaySeconds` (0–86400, counted from when that target publishes). Check `firstComment.available` per account in `post2all constraints <accountId...> --json` first; a `false` value means the account must be reconnected to grant comment permissions.

```bash
post2all post create \
  --content "Our new pricing is live." \
  --targets '[
    {
      "platform": "instagram",
      "accountId": "acc_instagram_123",
      "settings": {
        "firstComment": "Full breakdown: https://example.com/pricing",
        "firstCommentDelaySeconds": 120
      }
    }
  ]' \
  --delivery now
```

Publish an Instagram or Facebook Story with `settings.placement` set to `"story"`. A Story takes exactly one image or video, checked against `capability.story.media` in `post2all constraints <accountId...> --json`, never shows the post text, and rejects the settings listed in `capability.story.unsupportedFields`.

```bash
post2all post create \
  --media '[{"id":"media_story_9x16"}]' \
  --targets '[{"platform":"instagram","accountId":"acc_instagram_123","settings":{"placement":"story"}}]' \
  --delivery now
```

`post create` and `post update` print a `Warning:` line on stderr when scheduled posts are projected to fail because the trial or X post allowance runs out (an X post with a link uses 13 X posts). With `--json`, the same strings are in `warnings`. Check the allowance first with:

```bash
post2all usage
```

## Media

```bash
post2all media upload ./video.mp4 --json

post2all post create \
  --content "Product walkthrough" \
  --media '[{"id":"media_123","altText":"Product walkthrough showing the publishing workflow"}]' \
  --targets '[
    {
      "platform": "youtube",
      "accountId": "acc_youtube_123",
      "settings": {
        "title": "Product walkthrough",
        "privacyStatus": "unlisted"
      }
    }
  ]' \
  --delivery now
```

## Manage posts

```bash
post2all posts --status scheduled --limit 20 --json
post2all post get post_abc --json

post2all post update post_abc \
  --content "Updated copy" \
  --delivery scheduled \
  --scheduled-at "2026-07-21T10:00:00+05:30"

# Replace all destinations and settings
post2all post update post_abc \
  --targets '[{"platform":"linkedin","accountId":"acc_linkedin_123","settings":{}}]'

# Replace attached media and set per-media alt text
post2all post update post_abc \
  --media '[{"id":"media_456","altText":"Calendar view showing scheduled posts"}]'

post2all post cancel post_abc

# Inspect a post, then remove one published social post
post2all post get post_abc --json
post2all post delete-published post_abc --post-account-id post_account_1 --json

# Remove only the post2all record
post2all post delete post_abc
```

`post get --json` includes `deletion.available` and `deletion.reason` on each target. Use `post delete-published` only after `deletion.available` is `true` and the user confirms the destructive action. Private rollout platforms remain unavailable through the CLI. The post2all post stays intact.

Each target in `post get --json` also carries `firstComment.status` (`pending`, `sending`, `sent`, `failed`, `cancelled`, or `unknown`). Retry a `failed` comment or cancel a `pending` one:

```bash
post2all post first-comment-retry post_abc --post-account-id post_account_1 --json
post2all post first-comment-cancel post_abc --post-account-id post_account_1
```

`post delete` removes the record from post2all and cancels any pending schedule. Content already published to social platforms remains live there.

Draft, scheduled, failed, and partially failed posts can be updated while retained media is available. Arrays supplied to update replace their previous values.

## Comment automations (auto DM)

Answer new comments on an existing Instagram post (published through post2all or not) with one private DM per comment and/or a public reply:

```bash
post2all automation create --account acc_instagram_123 \
  --post-url https://www.instagram.com/p/ABC123/ \
  --keyword guide --keyword link --match-type contains \
  --dm "Here is the guide: https://example.com/guide" \
  --public-reply "Sent you a DM" --json

post2all automation list --account acc_instagram_123
post2all automation get <automationId>          # rules, 7-day stats, recent deliveries
post2all automation update <automationId> --disable
post2all automation update <automationId> --enable --exclude spam
post2all automation deliveries <automationId> --limit 50 --json
post2all automation delete <automationId>

# One keyword for every post of the account, including new ones
post2all automation create --account acc_instagram_123 --all-posts \
  --exclude-post 17912345678901234 \
  --keyword guide --dm "Here is the guide: https://example.com/guide"
post2all automation list --scope account
post2all automation update <automationId> --exclude-post 17912345678901234,17912345678905678
post2all automation update <automationId> --no-excluded-posts
```

`--all-posts` answers comments on every feed post, carousel and Reel of the account, old and new. It needs keywords, an account can hold up to 25, and `--exclude-post` leaves up to 50 posts out (on `update` it replaces the list). A post's own automation is checked first; among automations on all posts the oldest matching one replies. Each person gets the DM once per post.

Tap first and followers only:

```bash
# Send the DM only to people who follow the account
post2all automation create --account acc_instagram_123 --post-id 17912345678901234 \
  --keyword guide --dm "Here is the guide." --followers-only

# Opening message with a button first, then the DM with a link button
post2all automation update <automationId> --tap-first --link https://example.com/guide
post2all automation update <automationId> --no-followers-only --no-tap-first   # back to a direct DM
```

`--tap-first` sends an opening message with one button, and the DM follows when the person taps it or replies. `--followers-only` checks that the person follows the account first; it uses tap first on its own, so you do not need both flags. `--follow-check strict` sends only after Instagram confirms the follow; the default `lenient` sends anyway after two failed checks or when Instagram cannot confirm. Every text has a default. Change them with `--opening-message`, `--opening-button`, `--not-following-message`, `--retry-button` and `--link-button` (messages up to 640 characters, button labels up to 20). `--link` adds an https link as a button under the DM; it needs tap first and a DM message. `--no-link` removes it. Pass an empty string to a text or label flag, such as `--opening-message ""`, to go back to its default. `--followers-only` with `--no-tap-first` is refused. `automation get` shows taps, unlocks and follower check counts for the last 7 days, and the deliveries table has an `unlock` column.

`--post-id` takes the Instagram post id directly; `--post-url` is resolved by paging the account's post listing back about two years. Settings flags map to the `instagramCommentHook*` fields (`--keyword`, `--exclude`, `--match-mode any|keywords`, `--match-type`, `--dm`/`--no-dm`, `--public-reply`/`--no-public-reply`); the API validates them. Instagram allows one DM per comment, within 7 days of the comment.

## Inbox and Engagement (DMs and comments)

Read and answer DMs (Instagram, Bluesky) and comments (Instagram, Facebook Pages, Bluesky). The workspace owner turns Inbox and Engagement on for each account in the post2all app first; without it, commands return nothing or fail with `ACCOUNT_NOT_ELIGIBLE`.

```bash
# DMs
post2all inbox unread
post2all inbox conversations list --view needs_reply
post2all inbox conversations get <conversationId>
post2all inbox conversations messages <conversationId> --limit 20
post2all inbox conversations send <conversationId> \
  --message "Thanks for reaching out. It ships on Monday." \
  --idempotency-key reply-2026-12-24-1
post2all inbox conversations read <conversationId>
post2all inbox conversations archive <conversationId>
post2all inbox conversations unarchive <conversationId>
post2all inbox conversations sync --account <accountId>

# Comments
post2all inbox comments summary
post2all inbox comments posts --status pending
post2all inbox comments list --post-id <platformPostId>
post2all inbox comments reply <commentId> --message "Thank you!" \
  --idempotency-key reply-<commentId>
post2all inbox comments hide <commentId>
post2all inbox comments unhide <commentId>
post2all inbox comments handled <commentId>            # --undo puts it back to pending
post2all inbox comments handled-post --post-id <platformPostId>
post2all inbox comments handled-post --post-id <platformPostId> --undo --ids <id1>,<id2>
post2all inbox comments delete <commentId>
post2all inbox comments sync --account <accountId>
```

`conversations list` takes `--account`, `--platform instagram|bluesky`, `--status active|archived|all`, `--view needs_reply|unread|all|automated`, `--unread` or `--read`, `--cursor` and `--limit`. `comments list` takes `--account`, `--platform instagram|facebook|bluesky`, `--status pending|handled|all`, `--post-id`, `--include-own`, `--hidden` or `--visible`, `--cursor` and `--limit`. Every command takes `--json`. Put the global `--profile-id` before `inbox` to list one profile's accounts.

`send`, `reply`, `hide`, `unhide` and `delete` act on the platform right away and do not ask for confirmation. `read`, `archive`, `handled` and `handled-post` change post2all only.

Instagram allows a DM only for 24 hours after the person's last message. Outside that window `send` fails with `MESSAGING_WINDOW_CLOSED`; do not retry. You cannot start a new conversation. `send` also takes `--buttons <json>` (1 to 3) or `--quick-replies <json>` (1 to 13) on Instagram, never both.

Use `--idempotency-key` on `send` and `reply` so a retry cannot send twice. `conversations sync` is allowed once every 2 minutes per account and `comments sync` once every 60 seconds. On `RATE_LIMITED`, wait; do not loop.

## Main flags

| Flag                   | Description                                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--targets <json>`     | `PostTarget[]` containing `platform`, `accountId`, and platform-specific `settings`                            |
| `--delivery <mode>`    | `draft`, `now`, or `scheduled`                                                                                 |
| `--scheduled-at <iso>` | Required for scheduled delivery; must include `Z` or an explicit offset                                        |
| `--media <json>`       | Preferred media array with managed `id` or public HTTPS `url`, plus optional per-item `altText` and `userTags` |
| `--media-ids <ids>`    | Deprecated compatibility input for comma-separated IDs from `media upload`                                     |
| `--json`               | Return machine-readable JSON                                                                                   |

`--status` remains as a deprecated alias for `draft`, `scheduled`, and `publish_now`; new integrations should use `--delivery`. Direct `url` media remains caller-managed and must stay reachable until publishing/retries complete. Do not send `--media` and `--media-ids` together.

Import a temporary/public URL into post2all-managed storage when you want post2all to retain its own copy:

```bash
post2all media upload \
  --url "https://temporary.example.com/video.mp4" \
  --filename video.mp4
```

For stable media that you already host, no import is required:

```bash
post2all post create \
  --media '[{"url":"https://cdn.example.com/video.mp4","altText":"Product demo"}]' \
  --delivery draft
```

## Documentation

- [Changelog](https://github.com/zexahq/post2all-sdk/blob/main/CHANGELOG.md)
- [Agent skill](https://www.skills.sh/zexahq/post2all-agent/post2all)
- [REST API reference](https://www.post2all.com/docs/api-reference)
