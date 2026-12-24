# Changelog

All notable changes to the post2all SDK and CLI are documented here.

## 0.5.0 - 2026-12-24

### Added

- Inbox (DMs on Instagram and Bluesky): `listInboxConversations()`, `getInboxConversation()`, `updateInboxConversation()` (archive and restore), `listInboxMessages()`, `sendInboxMessage()`, `markInboxConversationRead()`, `syncInboxConversations()` and `getInboxUnreadCount()`.
- Engagement (comments on Instagram, Facebook Pages and Bluesky): `listInboxComments()`, `listInboxCommentPosts()`, `getInboxCommentSummary()`, `replyToInboxComment()`, `hideInboxComment()`, `unhideInboxComment()`, `setInboxCommentHandled()`, `setInboxPostCommentsHandled()`, `deleteInboxComment()` and `syncInboxComments()`.
- `sendInboxMessage()` and `replyToInboxComment()` take `{ idempotencyKey }`, so a retry cannot send twice.
- Lists return `{ data, pagination, meta }`. `meta.failedAccounts` names the accounts that could not be read.
- New error codes are exported as `INBOX_ERROR_CODES` and `ENGAGEMENT_ERROR_CODES`, including `CONVERSATION_NOT_FOUND`, `COMMENT_NOT_FOUND`, `ACTION_NOT_SUPPORTED` and `MESSAGING_WINDOW_CLOSED`. `messagingWindowExpiredAt(error)` reads when Instagram's 24-hour reply window closed. `ApiErrorBody.error` has an optional `details` object.
- Webhooks: `WEBHOOK_EVENT_TYPES` includes `message.received`, `message.sent` and `comment.received`. `messageWebhookDataSchema` and `commentReceivedWebhookDataSchema` parse their `data`.
- Schemas and types for conversations, messages, comments and comment posts are exported (`inboxConversationSchema`, `inboxMessageSchema`, `inboxCommentSchema`, `inboxCommentPostSchema`, `InboxConversation`, `InboxMessage`, `InboxComment`, `InboxCommentPost` and the input and response types). Response enums accept values a newer API may add.
- Comment automations, tap first and followers only: nine new optional `instagramCommentHook*` settings on comment automations and Instagram post targets. `DeliveryMode` (`direct` or `tap_to_unlock`), `OpeningMessage`, `OpeningButtonLabel`, `FollowGateEnabled`, `FollowGateMode` (`lenient` or `strict`), `NotFollowingMessage`, `RetryButtonLabel`, `LinkUrl` and `LinkButtonLabel`. `instagramCommentHookFollowGateEnabled: true` alone sends the DM only to followers. Every text has a default.
- Automation stats carry `tapped7d`, `unlocked7d`, `followGatePassed7d` and `followGateFailed7d`. Deliveries carry `unlock` (`commentAutomationUnlockSchema`, `CommentAutomationUnlock`). Responses from an API without these fields parse as `direct`, with zero counts and `unlock: null`.
- CLI: `automation create` and `automation update` take `--tap-first` / `--no-tap-first`, `--followers-only` / `--no-followers-only`, `--follow-check lenient|strict`, `--opening-message`, `--opening-button`, `--not-following-message`, `--retry-button`, `--link` and `--link-button`. `automation get` shows the new counts and an `unlock` column.
- On comment automation settings, `null` or a blank string clears the link (`instagramCommentHookLinkUrl`) and puts the five optional texts and button labels back to their defaults. `COMMENT_AUTOMATION_CLEARABLE_SETTINGS_KEYS` lists them. CLI: `automation update --no-link`, and an empty string for a text or label flag.
- CLI: `post2all inbox unread`, `post2all inbox conversations list|get|messages|send|read|archive|unarchive|sync` and `post2all inbox comments list|posts|summary|reply|hide|unhide|handled|handled-post|delete|sync`.

### Notes

- The workspace owner turns Inbox and Engagement on for each account in the post2all app. Other accounts return `ACCOUNT_NOT_ELIGIBLE`.
- `webhookEventEnvelopeSchema` in SDK versions before 0.5.0 rejects the three new event types. Upgrade before you subscribe an endpoint to them.
- 0.4.7 was not published to npm. 0.5.0 includes its changes.

## 0.4.7 - 2026-12-23

### Added

- Comment automations on all posts: `createCommentAutomation({ accountId, scope: "account", excludedPostIds?, settings })` answers matching comments on every feed post, carousel and Reel of the account, including posts published later and outside post2all. It needs keywords (`instagramCommentHookMatchMode: "any"` is refused); an account can hold up to 25, and `excludedPostIds` leaves up to 50 posts out. A post's own automation is checked first; among automations on all posts the oldest matching one replies. Each person gets the DM once per post. Without `scope`, requests behave as before.
- `updateCommentAutomation(id, { excludedPostIds })` replaces the posts left out. `listCommentAutomations({ scope })` filters by `post` or `account`.
- Automations carry `scope` and `excludedPosts`; deliveries carry `platformPostId`. Responses from an API without these fields parse with `scope: "post"`, `excludedPosts: []` and `platformPostId: null`. `commentAutomationScopeSchema`, `commentAutomationExcludedPostSchema`, `COMMENT_AUTOMATION_MAX_EXCLUDED_POSTS` and the `CommentAutomationScope` and `CommentAutomationExcludedPost` types are exported.
- CLI: `automation create --all-posts [--exclude-post <id>...]`, `automation list --scope post|account`, and `automation update --exclude-post <id>...` / `--no-excluded-posts`.

## 0.4.6 - 2026-12-07

### Added

- Media items accept `userTags` to tag people on Instagram posts, Reels and carousel items: `media: [{ id, userTags: [{ username, x, y }] }]`. Photo tags need `x` and `y` (0–1 fractions of the original image from its top-left corner); video tags take the username only. Publishing schemas expose `capability.media.userTags` (`mediaTypes`, `positionRequiredFor`, `maxPerPost`, 20 on Instagram) where tagging is available; other destinations and Instagram Stories ignore the tags. Post responses include `userTags` on media when someone is tagged. `mediaUserTagSchema`, `mediaUserTagsSchema` and the `MediaUserTag` type are exported. `updatePost({ media })` replaces the list, so resend `userTags` on items that should keep them.
- Instagram settings accept `locationId` for accounts connected through Facebook Login: the digits-only ID of a Facebook Page that has an address, on a feed image, Reel or carousel (not a Story). There is no location search yet; set it only when the ID is known.
- CLI: `--media` items may carry `userTags`.

### Changed

- Settings schemas refuse characters a platform does not allow: YouTube titles and descriptions cannot contain `<` or `>`.

## 0.4.5 - 2026-12-04

### Added

- `createPost()` and `updatePost()` responses include an optional `warnings` array when scheduled posts are projected to fail at publish time because the trial's successful-post limit or the X post allowance runs out. Older SDKs ignore the field.
- `getUsage()` reads `GET /api/v1/usage`: the trial and X post allowance, what scheduled posts will need, and projected failures. `usageForecastResponseSchema` and the `UsageForecastResponse` type are exported.
- CLI: `post2all usage`, and `post create` / `post update` print usage warnings after the result.
- Instagram and Threads settings accept `aiDisclosure` ("Made with AI"). post2all sends Meta's AI label with the post: `is_ai_generated` on Instagram posts, Reels and carousels, `is_made_with_ai` on Threads posts, never on carousel items. Instagram Stories list `aiDisclosure` in `capability.story.unsupportedFields`.
- Threads publishing schemas expose `capability.text.maxLinks` (5): Threads rejects posts with more different links than that, and bare domains such as `github.com/foo` count as links.
- `linkedinPageSettingsSchema` and the `LinkedinPageSettings` type for the `linkedin_page` platform, which is listed with `releaseStatus: "coming_soon"` and cannot be connected yet.

### Fixed

- `listAccountPlatforms()` and `post2all account platforms` failed with `INVALID_RESPONSE` on 0.4.4 once the API listed the `linkedin_page` platform. This version knows the platform, and the API no longer lists platforms that cannot be connected yet.

### Changed

- Generated publishing contract: Dribbble shot titles are limited to 64 characters (was 255), Telegram photos to 10 MB, and Instagram videos no longer have a 1920 px width cap.
- README: API limits are per minute and per workspace, and webhooks are available on every plan with API access.

## 0.4.4 - 2026-11-06

### Added

- Comment automations on existing Instagram posts, including posts not published through post2all: `listCommentAutomations`, `createCommentAutomation`, `getCommentAutomation`, `updateCommentAutomation` (rules and/or `enabled` to pause or resume), `deleteCommentAutomation`, and `listCommentAutomationDeliveries`, plus the `post2all automation list|get|create|update|delete|deliveries` CLI commands. `automation create --post-url` resolves an Instagram link through the account's post listing.
- `commentAutomationSettingsInputSchema` is built from the generated Instagram `instagramCommentHook*` fields; `getCommentAutomationCapability(platform)` and `capability.commentAutomation` expose the static `{ available, reply }` support.
- `ANALYTICS_LIMITS` exposes the public analytics range and page-size limits from the generated contract.

## 0.4.3 - 2026-11-04

### Added

- Instagram through Facebook Login in headless connections. `connectAccount("instagram", { connectionMethod: "facebook_login" })` and `post2all account connect instagram --connection-method facebook_login` sign the end user in with Facebook and connect every eligible Instagram professional account linked to the Facebook Pages they manage, which is the method that unlocks Reel audio. The default `instagram_login` connects one account directly, as before. Reconnects keep the account's existing method, so Instagram accounts connected through Facebook Login can now also be reconnected from the API, SDK, and CLI.
- `listAccountPlatforms()` reports Instagram's selectable methods under `connectionMethods`; the `instagramConnectionMethodSchema` export and `InstagramConnectionMethod` type are derived from the generated contract.

## 0.4.1 - Unreleased

### Added

- Instagram and Facebook Stories. Instagram and Facebook settings accept `placement: "feed" | "story"` (default `feed`). A Story publishes one image or video for 24 hours; the generated contract and `getPublishingSchema()` expose its limits as `capability.story.media` and list the settings a Story cannot use in `capability.story.unsupportedFields`. Stories never show the post text.
- `PUBLIC_PUBLISHING_CONTRACT.version` is now `5`.

## 0.4.0 - 2026-11-02

### Added

- First comments are public on X, Instagram, Facebook Pages, Threads, Bluesky, and Wircle targets. The generated contract now exposes `firstComment` (text, per-platform limit) and `firstCommentDelaySeconds` (integer 0–86400) in those platforms' settings schemas, and `getPublishingSchema()` reports per-account `firstComment: { available, reason }`.
- Added `retryFirstComment(postId, postAccountId)` and `cancelFirstComment(postId, postAccountId)` SDK methods, plus the `post first-comment-retry` and `post first-comment-cancel` CLI commands.

- Added typed social-account lifecycle SDK methods: `listAccountPlatforms`, `connectAccount`, `getAccountConnection`, `getAccount`, `reconnectAccount`, and `disconnectAccount`.
- Added CLI commands for starting OAuth/Telegram/Wircle connections, checking connection status, reconnecting exact provider identities, inspecting accounts, and disconnecting accounts.
- Added headless OAuth support for third-party SaaS integrations: end users can authorize social accounts without a post2all account or login session, then return to the caller's own redirect URL.
- Added typed SDK analytics methods: `getAccountAnalytics`, `listAccountAnalyticsPosts`, and `getPostAnalytics`.
- Added CLI analytics commands for account overview, provider-wide account posts, and per-target post analytics.
- Added typed analytics metric definitions, comparison data, pagination, refresh controls, and per-target availability statuses.
- Added Mastodon as a public platform. Connect with `connectAccount("mastodon", { handle: "you@mastodon.social" })` or `post2all account connect mastodon --handle you@mastodon.social`; the handle (or bare server) selects the Mastodon server to authorize against.
- Added the `mastodonSettingsSchema` export and `MastodonSettings` type for Mastodon targets: `mastodonVisibility` (`public`, `unlisted`, `private`), `contentWarning`, and `sensitive`.
- Added Slack as a public platform. Connect with `connectAccount("slack")` or `post2all account connect slack`; the authorization URL installs the post2all app into the workspace the user picks, and that workspace becomes the connected account.
- Added the `slackSettingsSchema` export and `SlackSettings` type for Slack targets: `channelId` (required; choose from the `destinations` returned by publishing options) and `unfurlLinks` (defaults to `true`).

### Changed

- Shared `content` is no longer required when every target carries its own `settings.caption`; each platform publishes its caption in place of the shared text. Media-less posts with any target missing a caption are still rejected.

### Notes

- Account OAuth redirects expose only safe completion identifiers/status. Provider tokens remain server-side, and reconnects reject mismatched provider identities.
- `redirectUrl` must use HTTPS except loopback HTTP for local development and is limited to 2048 characters.
- Account analytics default to the latest 30 inclusive UTC days and accept ranges up to 90 days.
- Provider-wide account post analytics can include posts published outside post2all when supported; these are identified by `origin: "external"`.
- Slack messages hold up to 4,000 characters and up to 10 files uploaded natively to the workspace (images up to 20 MB, videos up to 200 MB, mixed freely). Public channels post right away; invite the post2all app to a private channel first. Published-post deletion is available for Slack targets.
- Mastodon character limits are per server (500 by default) and reported per account in the publishing schema; links count as 23 characters and the content warning counts toward the limit. Media is up to 4 images (8 MB each) or 1 video (40 MB), not mixed. Published-post deletion is available for Mastodon targets.
- TikTok targets require post2all-managed media (`capability.media.requiresManagedMedia`); attach uploaded media by `id` rather than direct `url`.
- The generated public contract now also carries sanitized analytics schema metadata (ranges, sort keys, metric keys, formats, and public statuses) so SDK/CLI validation stays aligned with the monorepo contract source.

## 0.3.0 - 2026-08-18

### Added

- Added preferred per-media metadata through `media`, including optional `media[].altText`.
- Added generated `capability.media.altText` discovery so clients can check supported media types and platform-specific limits before sending alt text.
- Added CLI `--media <json>` support for per-media metadata on create and update operations.
- Added a non-blocking CLI update notice for interactive users. The check is cached for 24 hours, skipped for `--json` and non-interactive sessions, and can be disabled with `POST2ALL_DISABLE_UPDATE_CHECK=1`.
- Added CLI client identification and version headers so post2all can distinguish CLI-created posts from direct REST API usage.

### Changed

- New SDK, CLI, REST, and agent examples use the preferred `media: [{ id, altText? }]` shape.
- X intentionally does not expose media alt-text support.

### Deprecated

- Target-level `settings.altText` is deprecated. Existing server-side integrations that still send it remain supported as a compatibility fallback, but new clients should attach alt text to each media item instead.
- `mediaIds` / CLI `--media-ids` remain supported for compatibility with ID-only attachments. New integrations should prefer `media`, especially when attaching media metadata.

### Compatibility

- Existing REST and older CLI clients can continue using the previous request shapes.
- The new per-media fields are optional; clients that have not upgraded continue to publish without them.
