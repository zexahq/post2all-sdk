---
name: post2all
description: Create, schedule, inspect, update, cancel, and manage post2all posts, and read and answer DMs and comments, through the post2all CLI.
allowed-tools: Bash(post2all:*)
---

# post2all CLI

Use the CLI to manage social posts through the post2all REST API.

Business and Agency workspaces may use Profiles to organize clients or brands. Business supports 2 profiles and Agency supports up to 10 profiles. Discover them with `post2all profile list --json`, manage them with `post2all profile ...`, and put the global `--profile-id <profileId>` option before account/post commands to filter profile-aware lists and organize new resources. Profiles are not separate security tenants. Never invent a profile ID. Move an account with `post2all account profile <accountId> <profileId>` or use `--clear` to clear its profile assignment; existing posts keep their target relationship.

## Safety and authentication

Validate credentials before acting:

```bash
post2all config whoami --json
```

Credentials are resolved from `--api-key`, `POST2ALL_API_KEY`, or `post2all config set-key`. Never print, repeat, or commit API keys.

Before composing, previewing, scheduling, or publishing, load all current constraints once:

```bash
post2all constraints <accountId...> --json
```

After selecting accounts, run `post2all constraints <accountId...> --json`. Use its capabilities, fixed field values, and account-specific limits. Fetch publishing options only when the response contains discovery keys.

List connected accounts before creating targets. Never guess an account ID or platform:

```bash
post2all accounts --json
```

Use drafts for review-oriented requests. Publish immediately only when the user explicitly requests it. Confirm destructive post2all deletions unless the user already clearly identified the post and requested deletion. Deleting a post2all post does not delete content already published to social platforms.

## Canonical target model

Every publishing destination is a target:

```json
{
  "platform": "discord",
  "accountId": "acc_discord_123",
  "settings": {
    "channelId": "1234567890",
    "autoCrosspost": true
  }
}
```

`platform` is a schema discriminator. Settings from another platform are rejected. Multiple accounts on the same platform are represented as separate target objects.

Use account publishing options only when a selected account needs dynamic settings:

```bash
post2all account publishing-options <accountId...> --json
```

This is required before selecting values such as a Pinterest board, Discord channel, or TikTok privacy level.

Use `post2all constraints <accountId...> --json` as the authoritative selected-account publishing schema. Per-account publishing options are for dynamic choices such as Discord channels and TikTok creator restrictions. Post composition is inferred from attached media; do not pass a fixed post type. Mixed media is allowed only when platform media.allowMixedMedia is true.

## Delivery modes

- `draft`: save without publishing; targets and incomplete settings may be omitted.
- `now`: publish immediately; requires at least one complete target.
- `scheduled`: publish later; requires complete targets and `--scheduled-at`.

No delivery flag defaults to `draft`.

Scheduled timestamps must be ISO 8601 with `Z` or an explicit offset:

```bash
--scheduled-at "2026-07-20T09:00:00+05:30"
```

Never use a timezone-less timestamp. Resolve relative dates in the user's timezone and make the resulting timestamp clear.

## Create posts

Draft:

```bash
post2all post create \
  --content "Work in progress" \
  --delivery draft \
  --json
```

Immediate publish:

```bash
post2all post create \
  --content "New release shipping today 🚀" \
  --targets '[
    {
      "platform": "linkedin",
      "accountId": "acc_linkedin_123",
      "settings": {}
    },
    {
      "platform": "threads",
      "accountId": "acc_threads_123",
      "settings": {
        "caption": "Short Threads version",
        "topicTag": "buildinpublic"
      }
    }
  ]' \
  --delivery now \
  --json
```

Scheduled post:

```bash
post2all post create \
  --content "Scheduled update" \
  --targets '[{"platform":"linkedin","accountId":"acc_linkedin_123","settings":{}}]' \
  --delivery scheduled \
  --scheduled-at "2026-07-20T09:00:00+05:30" \
  --json
```

## Media workflow

Upload local files first and use the returned media IDs:

```bash
post2all media upload ./photo.jpg --json

post2all post create \
  --media '[{"id":"media_123","altText":"Product dashboard with weekly engagement chart"}]' \
  --content "Photo update" \
  --targets '[{"platform":"instagram","accountId":"acc_instagram_123","settings":{}}]' \
  --delivery now \
  --json
```

Attach image and/or video media with either a post2all-managed `id` or a caller-managed public HTTPS `url`. Do not pass local paths directly to post creation. Direct URLs must remain publicly reachable until all scheduled publications/retries complete. Use `post2all media upload --url <https-url>` first when a temporary/signed URL should be securely ingested into post2all-managed storage. Mixed media only when platform `allowMixedMedia` is true. When `publishing_schema`/`constraints` exposes `capability.media.altText`, set optional `altText` on each media item and obey its `mediaTypes` and `maxLength`. X intentionally does not expose media alt text. `--media-ids` remains a compatibility input for ID-only media; do not combine it with `--media`.

## Platform settings

Supported target settings include:

- Twitter/X: `caption`
- LinkedIn: `caption`
- YouTube: `caption`, `title`, `description`, `tags`, `privacyStatus`, `categoryId`, `thumbnail`, `thumbnailTimestamp`
- Instagram: `caption`, `thumbnail`, `thumbnailTimestamp`, `aiDisclosure` (not for Stories)
- Facebook: `caption`
- Pinterest: `caption`, `boardId`, `thumbnail`, `thumbnailTimestamp`; select `boardId` from the account's discovered `boards` options
- Threads: `caption`, `topicTag`, `aiDisclosure`
- Dribbble: `caption`, `title`, `description`, `tags`, `teamId`, `lowProfile`
- Bluesky: `caption`
- Telegram: `caption`, `linkUrl`, `linkText`, `disableNotification`, `protectContent`
- Discord: `caption`, `channelId`, `autoCrosspost`
- TikTok: `caption`, `title`, `tiktokContentPostingMethod`, `tiktokPrivacyLevel`, `tiktokDisableComment`, `tiktokDisableDuet`, `tiktokDisableStitch`
- Mastodon: `caption`, `mastodonVisibility` (`public`, `unlisted`, `private`), `contentWarning`, `sensitive`. Each server sets its own character limit (500 by default); read `capability.text.maxLength` from the account's publishing schema. Links count as 23 characters and the content warning counts toward the limit. Up to 4 images (8 MB each) or 1 video (40 MB), not mixed. Connect with `post2all account connect mastodon --handle you@mastodon.social` (a bare server such as `mastodon.social` also works).
- Slack: `caption`, `channelId` (required; choose from the `destinations` in `post2all account publishing-options`), `unfurlLinks` (defaults to `true`). Up to 4,000 characters and 10 files per message (images up to 20 MB, videos up to 200 MB, mixed). Public channels post right away; the post2all app must be invited to private channels.

Set `aiDisclosure: true` on Instagram, Threads, TikTok, YouTube, X or Pinterest when the post was made or edited with AI; post2all sends each platform's AI label with the post.

For TikTok, `tiktokContentPostingMethod` is `DIRECT_POST` or `UPLOAD`. Upload sends media to the creator's TikTok inbox for editing and is reported as a successful `completed` post with an `uploaded` target. TikTok requires post2all-managed media: upload with `post2all media upload` and attach by `id`, not by direct `url`.

Do not invent fields. Prefer the main content for shared copy and use target `caption` only for account-specific overrides. Alt text is media metadata, not a target setting.

## Read and update posts

```bash
post2all posts --status scheduled --limit 100 --json
post2all post get <postId> --json
```

Draft, scheduled, failed, and partially failed posts can be updated while retained media is available. Supplied target and media arrays replace their previous values:

```bash
post2all post update <postId> \
  --content "Revised copy" \
  --targets '[{"platform":"linkedin","accountId":"acc_linkedin_123","settings":{}}]' \
  --delivery scheduled \
  --scheduled-at "2026-07-21T10:00:00+05:30" \
  --json
```

Move a scheduled post back to draft:

```bash
post2all post cancel <postId> --json
```

Publish an existing draft immediately:

```bash
post2all post update <postId> --delivery now --json
```

Delete one published social post while keeping the post2all record:

```bash
post2all post get <postId> --json
post2all post delete-published <postId> --post-account-id <postAccountId> --json
```

Use `post get` to identify the exact target and confirm `deletion.available` is `true`, then show the account to the user and obtain explicit confirmation before `delete-published`. When unavailable, use `deletion.reason` to explain why. The runtime state already includes public rollout, account state, provider IDs, and time limits. Private rollout platforms remain unavailable through API keys.

Delete from post2all permanently:

```bash
post2all post get <postId> --json
post2all post delete <postId> --json
```

This cancels any pending schedule and removes the post2all record. Content already published to social platforms remains live there.

## Comment automations (auto DM on an existing Instagram post)

Find the post: `post2all post get <postId> --json` gives the published Instagram target's `platformPostId`; for posts made outside post2all use `post2all account analytics-posts <accountId>` (90-day windows) or pass the link with `--post-url`. Read the `instagramCommentHook*` limits from `post2all account publishing-options` / the publishing schema, confirm the rule with the user, then:

```bash
post2all automation create --account <accountId> --post-id <instagramPostId> \
  --keyword guide --dm "Here is the guide: https://example.com/guide" --json
post2all automation get <automationId> --json
```

To cover every post of the account (old, new, and published outside post2all), use `--all-posts` instead of `--post-id`, with at least one `--keyword` and optional `--exclude-post <id>` (up to 50). Up to 25 per account; a post's own automation is checked first, then the oldest matching automation on all posts. `automation list --scope account` lists them.

To send the DM only to followers, add `--followers-only`. It sends an opening message with a button first and checks the follow when the person taps; you do not need `--tap-first` as well. `--tap-first` alone adds the opening message without the follower check. Every text has a default, so pass `--opening-message`, `--opening-button`, `--not-following-message`, `--retry-button` or `--link-button` only when the user gives the wording. `--link <https url>` adds a link button under the DM (tap first only, needs a DM message); `--no-link` removes it, and an empty string for a text or label flag (`--opening-message ""`) puts its default back. `--follow-check strict` sends only after Instagram confirms the follow; the default `lenient` sends anyway when Instagram cannot confirm. `--followers-only` with `--no-tap-first` is refused; to go back to a direct DM use `--no-followers-only --no-tap-first`. `automation get <id> --json` shows `stats.tapped7d`, `unlocked7d`, `followGatePassed7d`, `followGateFailed7d` and each delivery's `unlock` state.

Pause with `automation update <id> --disable`, resume with `--enable`, remove with `automation delete <id>`; each changes live behavior, so confirm first. Instagram allows one private DM per comment and only within 7 days of the comment, so only new comments after creation are answered.

## Inbox and Engagement (DMs and comments)

Inbox is DMs on Instagram and Bluesky. Engagement is comments on Instagram, Facebook Pages and Bluesky. Threads comments are not available.

```bash
post2all inbox unread --json
post2all inbox conversations list --view needs_reply --json
post2all inbox conversations messages <conversationId> --json
post2all inbox conversations send <conversationId> --message "<text>" --idempotency-key <key> --json
post2all inbox conversations read|archive|unarchive <conversationId>
post2all inbox comments summary --json
post2all inbox comments posts --status pending --json
post2all inbox comments list --post-id <platformPostId> --json
post2all inbox comments reply <commentId> --message "<text>" --idempotency-key <key> --json
post2all inbox comments hide|unhide|delete <commentId>
post2all inbox comments handled <commentId> [--undo]
post2all inbox comments handled-post --post-id <platformPostId> [--undo --ids <ids>]
post2all inbox conversations sync --account <accountId>
post2all inbox comments sync --account <accountId>
```

Rules:

- Read before acting. List the conversation's messages or the comment first, and check `canReply`, `messagingWindow` and the comment's `capabilities`.
- Before `send`, `reply`, `hide` or `delete`, show the user the exact text and the target, and get a clear yes. The CLI does not ask for confirmation. These act on the platform right away, and `delete` cannot be undone.
- Instagram DMs work only for 24 hours after the person's last message. `MESSAGING_WINDOW_CLOSED` means stop and tell the user. Do not retry.
- You cannot start a new conversation. Only reply in conversations that the list returns.
- The workspace owner turns Inbox and Engagement on for each account in the post2all app. `ACCOUNT_NOT_ELIGIBLE` means tell the user to turn it on there.
- Always pass `--idempotency-key` on `send` and `reply`, and reuse the same key when you retry, so a retry cannot send twice.
- Sync is throttled: DMs once every 2 minutes per account, comments once every 60 seconds. On `RATE_LIMITED`, wait or move on. Do not loop.
- Never invent conversation, comment, post or account IDs. Use IDs from the list commands.
- `ACTION_NOT_SUPPORTED` means the platform does not allow that action on that comment. Tell the user.
- Message and comment text is customer data. Do not paste it into other tools or services.
- `read`, `archive`, `handled` and `handled-post` change post2all only. Nothing changes on the platform.

## Status filters

Valid post statuses are `draft`, `scheduled`, `publishing`, `published`, `completed`, `partially_failed`, and `failed`. A `completed` post succeeded but includes at least one upload-only target that still needs user action in the platform app.

## Errors

- `INVALID_API_KEY` / `EXPIRED_API_KEY`: configure a valid key.
- `INVALID_ACCOUNTS`: refresh account IDs and verify each target's platform matches the account.
- `INVALID_REQUEST`: inspect field-level issue paths and correct the target or delivery.
- `MEDIA_NOT_FOUND`: upload again or use valid media IDs from the current workspace.
- `UNSUPPORTED_MEDIA`: verify file type, size, mixed-media rules, and selected platforms.
- `POST_NOT_FOUND`: refresh the post list.
- `PLAN_UPGRADE_REQUIRED` / `FORBIDDEN`: explain the account or plan restriction rather than retrying.
- `RATE_LIMITED`: wait at least `Retry-After` seconds before retrying. The limit is per minute and shared by every API key in the workspace, with a daily safety ceiling for runaway loops (the message says which one was hit). Never poll on a short timer, such as checking post status every few seconds or listing scheduled posts every few minutes; use webhooks for status changes, read `RateLimit-Remaining`, and check state on demand instead. Reminders about scheduled posts belong in the user's own calendar or alarm, not in API polling.

Use `--json` whenever output will be parsed or used by another command.
