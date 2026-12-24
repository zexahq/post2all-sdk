# @post2all/sdk

Type-safe TypeScript client for the post2all REST API.

Full guides and examples: [post2all TypeScript SDK documentation](https://www.post2all.com/docs/sdk).

## Install

```bash
pnpm add @post2all/sdk
```

## Create a post

```ts
import { Post2allClient } from "@post2all/sdk";

const client = new Post2allClient({
  apiKey: process.env.POST2ALL_API_KEY!,
});

const { post } = await client.createPost({
  content: "New release shipping today 🚀",
  targets: [
    {
      platform: "discord",
      accountId: "acc_discord_123",
      settings: {
        channelId: "1234567890",
        autoCrosspost: true,
      },
    },
    {
      platform: "threads",
      accountId: "acc_threads_123",
      settings: {
        caption: "A shorter Threads version",
        topicTag: "buildinpublic",
      },
    },
  ],
  delivery: { mode: "now" },
});
```

For production creates, pass a stable idempotency key so a timeout can be retried without creating a second post:

```ts
await client.createPost(input, { idempotencyKey: "customer-job-123" });
```

`createPost()` and `updatePost()` may return a non-blocking `warnings` array next to `post`. It appears when scheduled posts are projected to fail at publish time because the trial's successful-post limit or the X post allowance runs out (an X post with a link in its text or first comment uses 13 X posts). The post is still saved; show the warnings to your user. `getUsage()` returns the same forecast before you compose:

```ts
const usage = await client.getUsage();
if (usage.applicable) {
  for (const limit of usage.limits) {
    console.log(limit.kind, limit.remaining, limit.projectedFailures);
  }
  usage.warnings.forEach((warning) => console.warn(warning));
}
```

With the default `baseUrl`, API requests do not follow HTTP redirects (`redirect: "manual"`), so your `x-api-key` is never forwarded to another host. A custom `baseUrl` keeps the fetch default; pass `redirect: "manual"` to opt in to the same protection.

`targets` is a discriminated union. Once `platform` is selected, TypeScript and Zod only accept settings supported by that platform.

Platform IDs, settings fields, fixed enums, limits, static account-connection metadata, the `publishedDeletion.available` capability, and sanitized analytics schema metadata are generated from the private monorepo's public contract. Do not edit the generated contract file in this repository; the release synchronization job regenerates it.

## Connect social accounts from your SaaS

post2all can be the social-account backend for your own product. Your server keeps the post2all API key; the end user's browser only visits the social provider authorization page and your own callback URL.

```ts
const started = await client.connectAccount("instagram", {
  redirectUrl: "https://app.example.com/settings/social/complete",
});

// Send the user's browser to started.authorizationUrl.
console.log(started.connectionId, started.authorizationUrl);
```

The user does **not** need a post2all account, post2all login, or post2all browser session. After the provider callback, post2all returns the browser to your `redirectUrl`. Verify the authoritative result from your backend:

```ts
const connection = await client.getAccountConnection(started.connectionId);

if (connection.status === "connected") {
  const account = await client.getAccount(connection.accountIds[0]);
  console.log(account.account);
}
```

Never expose your post2all API key in browser code. The browser redirect is a UX handoff; use `getAccountConnection()` server-side before trusting the result.

Instagram also accepts `connectionMethod: "facebook_login"`, which signs the user in with Facebook and connects every eligible Instagram professional account linked to the Facebook Pages they manage (the method that unlocks Reel audio). The default, `instagram_login`, connects one account directly.

Reconnect the exact provider identity later if credentials expire or scopes change:

```ts
const reconnect = await client.reconnectAccount("acc_instagram_123", {
  redirectUrl: "https://app.example.com/settings/social/complete",
});
```

post2all rejects a reconnect if the newly authorized provider identity does not match the existing account.

### Profiles for clients and SaaS tenants

Business, Agency, and credit-based workspaces can keep clients, brands, or customers in optional Profiles. Business supports up to 2 profiles, Agency up to 10, and credit workspaces up to 10,000. Profiles are organization/filtering contexts, not separate API credentials or tenant authorization boundaries.

```ts
const { profile } = await client.createProfile({
  name: "Acme",
  externalId: "customer_123",
});
const acme = client.forProfile(profile.id);
const accounts = await acme.listAccounts();
```

The profile client sends `x-profile-id` automatically. It is an organization/filtering context, not a separate security credential: profile-aware lists are filtered, new connections are assigned to that profile, and new posts are organized under it. Profile management remains organization-scoped.

Move an account with `setAccountProfile(accountId, profileId)` or pass `null` to clear its profile assignment. Each account belongs to at most one profile at a time. Moving an account does not move historical posts or break existing drafts, schedules, retries, analytics, or post targets. Deleting a profile preserves its accounts and posts as profile-less resources.

The recommended SaaS pattern is to keep one root client for organization-level profile management, then use one scoped client per customer:

```ts
const root = new Post2allClient({
  apiKey: process.env.POST2ALL_API_KEY!,
});

const { profile } = await root.createProfile({
  name: "Acme",
  externalId: "customer_123",
});

const acme = root.forProfile(profile.id);

const started = await acme.connectAccount("instagram", {
  redirectUrl: "https://app.example.com/social/complete",
});

const { accounts } = await acme.listAccounts();
const posts = await acme.listPosts();
```

Omitting profile context means the complete workspace. `externalId` is optional and is intended for mapping a post2all profile to your own customer or tenant ID. Keep the workspace API key on your trusted backend; the workspace remains the authorization boundary.

Telegram uses the same API with a bot-code response, and Wircle accepts credentials directly:

```ts
const telegram = await client.connectAccount("telegram");

const wircle = await client.connectAccount("wircle", {
  credentials: {
    apiKey: process.env.WIRCLE_API_KEY!,
    profileHandle: "@maker",
  },
});
```

Mastodon accounts live on independent servers, so pass the account's handle (or just its server, such as `mastodon.social`) as `handle`. The server must be reachable; post2all registers an OAuth app on it and returns the server's authorization URL:

```ts
const mastodon = await client.connectAccount("mastodon", {
  handle: "you@mastodon.social",
  redirectUrl: "https://app.example.com/social/complete",
});
```

Pass the same `handle` option to `reconnectAccount()` when reconnecting a Mastodon account.

## Delivery modes

```ts
await client.createPost({
  content: "Work in progress",
  delivery: { mode: "draft" },
});

await client.createPost({
  content: "Scheduled announcement",
  targets: [
    {
      platform: "linkedin",
      accountId: "acc_linkedin_123",
      settings: {},
    },
  ],
  delivery: {
    mode: "scheduled",
    scheduledAt: "2026-07-20T09:00:00+05:30",
  },
});
```

Drafts may omit targets and incomplete publishing settings. Immediate and scheduled delivery require valid targets, media, and all required platform settings.

## Account publishing options

Load the selected-account schema once before composing:

```ts
const schema = await client.getPublishingSchema([accountId]);
console.log(schema.accounts); // Fixed choices and account-specific limits, including X tiers
```

Use account publishing options before rendering or submitting dynamic settings such as Discord channels or TikTok privacy choices:

```ts
const options = await client.getPublishingOptions(["acc_discord_123"]);
console.log(options.accounts[0]?.destinations);
console.log(options.accounts[0]?.boards);
```

Instagram accounts connected through Facebook list the `reelAudio` lookup in their publishing schema (`lookups: ["reelAudio"]`, and `reelAudioId` carries `lookup: "reelAudio"`). Search audio through the same call; omit `query` for trending audio:

```ts
const audio = await client.getPublishingOptions(["acc_instagram"], {
  reelAudioSearch: { query: "lofi", audioType: "music" },
});
const track = audio.accounts[0]?.reelAudio?.[0];
// settings for a single-video Reel:
// { reelAudioId: track.id, reelAudioVolume: 80, reelVideoVolume: 20 }
```

The same accounts accept an optional `locationId` on a feed image, Reel, or carousel (not a Story): the digits-only ID of a Facebook Page that has an address, found on that Page under About → Page transparency → Page ID. There is no location search; set it only when you know the ID.

Instagram `collaborators` takes up to 3 usernames to invite as co-authors on feed images, Reels, and carousels. Facebook video posts accept an optional `title`. Accounts connected through Instagram Login cannot add Reel audio or a location; a post that sets either is rejected.

`capability` is the authoritative, account-specific constraint set. Read it before composing or validating a post instead of hard-coding platform limits. For example, an X account's `capability.text.maxLength` reflects whether that account is Free, Basic, Premium, or Premium+.

Do not send a fixed post type. Composition is inferred from attached media. Mixed image/video is allowed only when platform `media.allowMixedMedia` is true. When `capability.media.altText` is present, each attached media item may include its own `altText`; use the returned media types and maximum length. X intentionally does not expose media alt text. When `capability.media.userTags` is present (Instagram posts and Reels), media items may also carry `userTags: [{ username, x, y }]`: photo tags need `x` and `y` (0–1 fractions of the original image from its top-left corner), video tags take the username only, and a post carries at most `maxPerPost` tags. Other destinations and Instagram Stories ignore them. `updatePost({ media })` replaces the list, so resend `userTags` on items that should keep them.

Mastodon settings are `caption`, `mastodonVisibility` (`public`, `unlisted` for quiet public, or `private` for followers only; defaults to `public`), `contentWarning`, and `sensitive` (blurs attached media; image and video posts only). Each server sets its own character limit (500 by default, which the schema reports per account in `capability.text.maxLength`); links count as 23 characters and the content warning counts toward the limit. Attach up to 4 images (8 MB each) or 1 video (40 MB); images and video cannot be mixed. Published-post deletion is available for Mastodon targets.

Slack settings are `caption`, `channelId` (required; pick it from the `destinations` returned by `getPublishingOptions()`), and `unfurlLinks` (defaults to `true`; set `false` to post links without Slack preview cards). Messages hold up to 4,000 characters and up to 10 files, uploaded natively to the workspace: images (GIF, JPEG, PNG, WebP) up to 20 MB each and videos (MP4, MOV, WebM) up to 200 MB each, mixed freely. Public channels post right away; invite the post2all app to a private channel first. Published-post deletion is available for Slack targets.

```ts
import { mastodonSettingsSchema } from "@post2all/sdk";

await client.createPost({
  content: "Release notes are up: https://example.com/changelog",
  targets: [
    {
      platform: "mastodon",
      accountId: "acc_mastodon_123",
      settings: mastodonSettingsSchema.parse({
        mastodonVisibility: "unlisted",
        contentWarning: "Release notes",
        sensitive: false,
      }),
    },
  ],
  delivery: { mode: "now" },
});
```

TikTok requires post2all-managed media (`capability.media.requiresManagedMedia`): upload or import files with `uploadMedia()` / `uploadMediaFromUrl()` and attach them by `id`; direct caller-managed `url` media is rejected for TikTok targets.

## First comments

X, Instagram (feed posts and reels), Facebook Pages, Threads, Bluesky, and Wircle targets accept an optional `firstComment` that the same account posts under the published post, plus `firstCommentDelaySeconds` (integer, 0–86400) counted from the moment that target publishes. Check `schema.accounts[i].firstComment` from `getPublishingSchema()` first: when `available` is `false`, show the `reason` (usually the account must be reconnected to grant comment permissions) and omit both fields. The per-platform comment length is reported in `capability.fields.firstComment.maxLength`. A delay without a comment is rejected. On X each comment is one extra API create, billed like a post.

```ts
await client.createPost({
  content: "Our new pricing is live.",
  targets: [
    {
      platform: "instagram",
      accountId: "acc_instagram_123",
      settings: {
        firstComment: "Full breakdown: https://example.com/pricing",
        firstCommentDelaySeconds: 120,
      },
    },
  ],
  delivery: { mode: "now" },
});
```

Each published target reports `firstComment: { status, dueAt, sentAt, platformCommentId, error }` from `getPost()`. Retry a definitively `failed` comment or cancel a `pending` one without touching the parent post:

```ts
await client.retryFirstComment("post_abc", "post_account_1");
await client.cancelFirstComment("post_abc", "post_account_1");
```

A comment in `unknown` state cannot be retried automatically; check the platform before resending.

## Instagram and Facebook Stories

Instagram and Facebook targets accept `placement: "story"` to publish one image or video as a 24-hour Story (the default is `"feed"`). Validate the attachment against `capability.story.media` from `getPublishingSchema()` instead of `capability.media`, and omit every setting listed in `capability.story.unsupportedFields` (such as `caption`, `firstComment`, or Instagram Reel options). Stories never show the post text.

```ts
await client.createPost({
  media: [{ id: "media_story_9x16" }],
  targets: [
    {
      platform: "instagram",
      accountId: "acc_instagram_123",
      settings: { placement: "story" },
    },
    {
      platform: "facebook",
      accountId: "acc_facebook_123",
      settings: { placement: "story" },
    },
  ],
  delivery: { mode: "now" },
});
```

## Comment automations (auto DM)

A comment automation answers new comments on one existing Instagram post, whether or not post2all published it: one private DM per matching comment and/or a public reply. Check `getCommentAutomationCapability("instagram").available` (or `capability.commentAutomation` in `getPublishingSchema()`), and read the `instagramCommentHook*` field limits from the account's publishing schema.

Find the post's `platformPostId` on a published Instagram target from `getPost()`, or in `listAccountAnalyticsPosts()` for any post on the account (each call covers at most `ANALYTICS_LIMITS.maxRangeDays` days; step back through earlier windows for older posts).

```ts
const { automation, warnings, created } = await client.createCommentAutomation(
  {
    accountId: "acc_instagram_123",
    platformPostId: "17890000000000001",
    settings: {
      instagramCommentHookMatchMode: "keywords",
      instagramCommentHookKeywords: ["guide"],
      instagramCommentHookMatchType: "contains",
      instagramCommentHookReplyMessage:
        "Here is the guide: https://example.com/guide",
      instagramCommentHookDmEnabled: true,
    },
  },
  { idempotencyKey: "guide-post-automation" },
);

await client.updateCommentAutomation(automation.id, { enabled: false }); // pause
await client.updateCommentAutomation(automation.id, { enabled: true }); // resume
const { deliveries } = await client.listCommentAutomationDeliveries(
  automation.id,
);
```

Creating on a post that already has an automation updates it and returns `created: false`.

For every post of the account, including posts published later or outside post2all, pass `scope: "account"` without `platformPostId`. It needs keywords (`instagramCommentHookMatchMode: "any"` is refused), an account can hold up to 25, and `excludedPostIds` leaves up to 50 posts out (`updateCommentAutomation(id, { excludedPostIds })` replaces the list). A post's own automation is checked first; among automations on all posts the oldest matching one replies. Each person gets the DM once per post. Responses carry `scope` and `excludedPosts`; `post` fields are null for `scope: "account"`. Filter with `listCommentAutomations({ scope: "account" })`.

### Tap first and followers only

By default the DM goes out right away (`instagramCommentHookDeliveryMode: "direct"`). With `"tap_to_unlock"` the person first gets a short opening message with one button, and the DM follows when they tap it or reply. To send the DM only to followers, set `instagramCommentHookFollowGateEnabled: true`. That is enough: without a delivery mode the API uses `tap_to_unlock`.

```ts
await client.updateCommentAutomation(automation.id, {
  settings: {
    instagramCommentHookFollowGateEnabled: true,
    instagramCommentHookLinkUrl: "https://example.com/guide", // optional button under the DM
  },
});
```

- Every text has a default, so the other fields are optional: `instagramCommentHookOpeningMessage` and `instagramCommentHookNotFollowingMessage` (up to 640 characters), `instagramCommentHookOpeningButtonLabel`, `instagramCommentHookRetryButtonLabel` and `instagramCommentHookLinkButtonLabel` (up to 20). Responses return `null` for a text that uses its default. On a comment automation, send `null` (or an empty string) for a text or label to go back to the default, and `instagramCommentHookLinkUrl: null` to remove the link. On update, a field you leave out keeps its value. Other settings refuse `null`.
- `instagramCommentHookFollowGateMode` is `lenient` (the default: the DM is sent anyway after two failed checks or when Instagram cannot confirm) or `strict` (only after Instagram confirms the follow).
- `instagramCommentHookLinkUrl` must be an https link. It works only with `tap_to_unlock` and needs a DM message. A DM message over 640 characters gets the link added as text instead of a button.
- The follower check with an explicit `direct` is refused with `INVALID_REQUEST`. To go back to `direct` while the check is on, send `instagramCommentHookFollowGateEnabled: false` in the same update.
- The same nine fields work on Instagram post target settings when you create a post with a comment hook.

`automation.stats` adds `tapped7d`, `unlocked7d`, `followGatePassed7d` and `followGateFailed7d`. Each delivery has `unlock`: `null` for `direct`, otherwise `{ state, tapped, linkSent, followGateResult, error }`. `state` is `awaiting_tap`, `awaiting_follow`, `completed` or `expired`; `followGateResult` is `passed`, `failed`, `unverified` or `null`. Responses from an API without these fields parse as `direct`, with zero counts and `unlock: null`.

`status` is `on`, `paused`, `needs_attention` (post2all paused it; see `pausedReason`), or `waiting`. Instagram accepts one private reply per comment and only within 7 days of the comment, so only new comments are answered.

## Inbox and Engagement (DMs and comments)

Inbox covers DMs on Instagram and Bluesky. Engagement covers comments on Instagram, Facebook Pages and Bluesky. Threads comments are not available. The workspace owner turns Inbox and Engagement on for each account in the post2all app. Accounts without it return nothing in lists, and actions on them fail with `ACCOUNT_NOT_ELIGIBLE`.

```ts
import { Post2allApiError, messagingWindowExpiredAt } from "@post2all/sdk";

const {
  data: conversations,
  pagination,
  meta,
} = await client.listInboxConversations({ view: "needs_reply", limit: 25 });
// meta.failedAccounts lists accounts that could not be read.

const conversation = conversations[0];
const { data: messages } = await client.listInboxMessages(conversation.id);

try {
  const { data: message } = await client.sendInboxMessage(
    conversation.id,
    { message: "Thanks for reaching out. It ships on Monday." },
    { idempotencyKey: `reply-${conversation.id}-1` },
  );
} catch (error) {
  if (
    error instanceof Post2allApiError &&
    error.code === "MESSAGING_WINDOW_CLOSED"
  ) {
    // Do not retry. The person has to write first.
    console.log("Window closed at", messagingWindowExpiredAt(error));
  }
}

await client.markInboxConversationRead(conversation.id);
await client.updateInboxConversation(conversation.id, { status: "archived" });
const { data: unread } = await client.getInboxUnreadCount();
```

Instagram allows a DM only for 24 hours after the person's last message. Check `conversation.messagingWindow` and `conversation.canReply` first. There is no way to start a new conversation. Instagram messages take up to 3 `buttons` or up to 13 `quickReplies`, never both. Bluesky takes neither. Reading messages marks nothing read. `markInboxConversationRead()` and archiving change post2all only, except that on Bluesky marking read also clears the account's own unread state.

```ts
const { data: comments } = await client.listInboxComments({
  status: "pending",
  platform: "instagram",
});
const comment = comments[0];

if (comment.capabilities.canReply) {
  const { data } = await client.replyToInboxComment(
    comment.id,
    { message: "Thank you!" },
    { idempotencyKey: `reply-${comment.id}` },
  );
  // data.comment is now handled. data.reply is the new public reply.
}

await client.hideInboxComment(comment.id); // unhideInboxComment() shows it again
await client.setInboxCommentHandled(comment.id, true);
await client.deleteInboxComment(comment.id); // deletes it on the platform

const { data: posts } = await client.listInboxCommentPosts({
  status: "pending",
});
const { data: changed } = await client.setInboxPostCommentsHandled({
  postId: posts[0].platformPostId,
  handled: true,
});
// Undo with { postId, handled: false, ids: changed.ids }.

const { data: summary } = await client.getInboxCommentSummary();
```

Replying, hiding and deleting act on the platform. Check `comment.capabilities` first; an action the platform does not allow fails with `ACTION_NOT_SUPPORTED`. Handled state lives in post2all only. A reply marks the comment handled.

Pass `idempotencyKey` to `sendInboxMessage()` and `replyToInboxComment()`. A timed-out request may still have sent the message, and a retry with the same key cannot send it twice. A replay sets `idempotencyReplayed` in the `onResponse` metadata.

`syncInboxConversations(accountId)` queues a DM sync, once every 2 minutes per account. `syncInboxComments(accountId)` fetches new comments right away, once every 60 seconds per account. Both fail with `RATE_LIMITED` when called sooner; wait for `retryAfterSeconds` and do not loop. post2all already keeps both up to date on its own.

Error codes for these methods are exported as `INBOX_ERROR_CODES` and `ENGAGEMENT_ERROR_CODES`: `CONVERSATION_NOT_FOUND`, `COMMENT_NOT_FOUND`, `ACCOUNT_NOT_FOUND`, `ACCOUNT_NOT_ELIGIBLE`, `ACCOUNT_RECONNECT_REQUIRED`, `ACCOUNT_DISCONNECTED`, `MESSAGING_WINDOW_CLOSED`, `ACTION_NOT_SUPPORTED`, `RATE_LIMITED`, `IDEMPOTENCY_CONFLICT`, `IDEMPOTENCY_IN_PROGRESS` and `PROVIDER_ERROR`.

Message and comment text is your customers' data. Stored attachment URLs are signed and expire after about an hour.

## Credit billing and publishing capacity

Organizations manually onboarded onto credit billing can inspect their prepaid access and selected-account rolling publishing capacity:

```ts
const billing = await client.getBilling();
const xPricing = await client.getXApiPricing();
const limits = await client.getPublishingLimits(["acc_instagram_123"]);
```

`getBilling()` is organization-wide and includes current-period X API counts and spend. `getXApiPricing()` returns the canonical zero-markup X rates: currently 15,000 micros per post without a URL and 200,000 micros per post containing a URL. `getPublishingLimits()` preserves `forProfile()` scope and returns an advisory snapshot; publish-time enforcement remains authoritative and automatically defers targets that have exhausted capacity.

## Credit-organization webhooks

Workspace owners and admins on any plan with API access manage webhook endpoints in the post2all dashboard; billing events are sent only to credit workspaces. The SDK verifies incoming deliveries:

```ts
import { verifyWebhookSignature } from "@post2all/sdk";

const valid = verifyWebhookSignature({
  rawBody,
  secret: process.env.POST2ALL_WEBHOOK_SECRET!,
  eventId: headers.get("x-post2all-event-id") ?? "",
  timestamp: headers.get("x-post2all-timestamp") ?? "",
  signature: headers.get("x-post2all-signature") ?? "",
});
```

The dashboard shows the signing secret only once after endpoint creation. Deliveries are at least once; store the secret server-side and deduplicate on the stable event ID.

`WEBHOOK_EVENT_TYPES` lists every event type. Three cover the Inbox and Engagement: `message.received` (a person sent a DM), `message.sent` (a DM went out from post2all, an automation, or the Instagram or Bluesky app) and `comment.received` (a new comment that is not the account's own). Parse the envelope, then the event's `data`:

```ts
import {
  commentReceivedWebhookDataSchema,
  messageWebhookDataSchema,
  webhookEventEnvelopeSchema,
} from "@post2all/sdk";

const event = webhookEventEnvelopeSchema.parse(JSON.parse(rawBody));
if (event.type === "message.received" || event.type === "message.sent") {
  const message = messageWebhookDataSchema.parse(event.data);
  console.log(message.conversationId, message.text);
}
if (event.type === "comment.received") {
  const { comment } = commentReceivedWebhookDataSchema.parse(event.data);
  console.log(comment.id, comment.text);
}
```

`webhookEventEnvelopeSchema` accepts only the event types this SDK version knows. SDK versions before 0.5.0 reject the three new types, so upgrade before you subscribe an endpoint to them.

Use `onResponse` to collect request IDs and request-quota metadata without changing any method's return shape:

```ts
const client = new Post2allClient({
  apiKey: process.env.POST2ALL_API_KEY!,
  onResponse: ({ requestId, rateLimit }) => console.log(requestId, rateLimit),
});
```

## Analytics

Read normalized account metrics, time series, provider metric definitions, and previous-period comparisons:

```ts
const analytics = await client.getAccountAnalytics("acc_instagram_123", {
  startDate: "2026-08-01",
  endDate: "2026-08-31",
});

console.log(analytics.metrics);
console.log(analytics.comparisons);
```

The default range is the latest 30 inclusive UTC days and the maximum range is 90 days. Pass `refresh: true` only when you explicitly need fresh provider data instead of the normal analytics cache.

Compare provider-wide post performance:

```ts
const posts = await client.listAccountAnalyticsPosts("acc_instagram_123", {
  sortBy: "views",
  sortDirection: "desc",
  limit: 20,
});
```

Supported platforms can return posts that were published outside post2all. Use `origin` to distinguish matched post2all posts from `external` provider posts; unmatched external posts intentionally omit `postId` and `postAccountId`.

Read analytics for every target of a post2all post:

```ts
const result = await client.getPostAnalytics("post_abc");
```

Inspect each target's `analyticsStatus` before interpreting an empty metrics array. Unavailable provider data, reconnect requirements, unpublished targets, and provider errors are not zero engagement.

## Retry failed post targets

Retry a failed or partially failed post without republishing successful targets:

```ts
await client.retryPost("post_abc");
```

Schedule only the failed-target retry for later when needed:

```ts
await client.retryPost("post_abc", {
  scheduledAt: "2026-09-21T14:00:00+05:30",
});
```

For example, if Instagram and YouTube succeeded but TikTok failed, `retryPost()` publishes only the failed TikTok target.

## Media

```ts
const { media } = await client.uploadMedia("./video.mp4");

await client.createPost({
  content: "Product walkthrough",
  media: [
    {
      id: media.id,
      altText: "Product walkthrough showing the publishing workflow",
    },
  ],
  targets: [
    {
      platform: "youtube",
      accountId: "acc_youtube_123",
      settings: {
        title: "Product walkthrough",
        privacyStatus: "unlisted",
      },
    },
  ],
  delivery: { mode: "now" },
});
```

If your application already hosts stable public HTTPS media, you can skip uploading and attach the URL directly:

```ts
await client.createPost({
  content: "Launch",
  media: [
    {
      url: "https://cdn.example.com/launch.mp4",
      altText: "Launch walkthrough",
    },
  ],
  targets,
  delivery: { mode: "scheduled", scheduledAt: "2026-10-20T09:00:00Z" },
});
```

Direct URL media stays caller-managed and must remain publicly reachable until every scheduled publish/retry completes. If the URL is temporary or signed, securely ingest a managed copy first:

```ts
const { media } = await client.uploadMediaFromUrl(
  "https://temporary.example.com/launch.mp4",
  "launch.mp4",
);
```

`mediaIds` remains accepted for compatibility when you only need to attach managed media IDs. New integrations should prefer `media`, which accepts either `{ id }` or `{ url }` entries and optional per-media alt text. Do not send both `media` and `mediaIds` in one request.

## API

- `listProfiles(input?)`
- `getProfile(profileId)`
- `createProfile(input)`
- `updateProfile(profileId, input)`
- `deleteProfile(profileId)`
- `forProfile(profileId)`
- `listAccounts()`
- `listAccountPlatforms()`
- `connectAccount(platform, input?)`
- `getAccountConnection(connectionId)`
- `getAccount(accountId)`
- `reconnectAccount(accountId, input?)`
- `disconnectAccount(accountId)`
- `setAccountProfile(accountId, profileId)`
- `getAccountAnalytics(accountId, input?)`
- `listAccountAnalyticsPosts(accountId, input?)`
- `getPublishingSchema(accountIds)`
- `getPublishingOptions(accountIds, searches?)`
- `getAccountPublishingOptions(accountId)` (compatibility)
- `getUsage()` — trial and X post allowance, scheduled demand, and projected failures (not applicable to credit-based organizations)
- `getBilling()` (credit-based organizations only)
- `getXApiPricing()` (credit-based organizations only)
- `getPublishingLimits(accountIds)` (credit-based organizations only)
- `uploadMedia(path)`
- `uploadMediaFromUrl(url, filename?)` — securely imports a public HTTPS URL into post2all-managed storage
- `createMediaUpload(input)`
- `confirmMediaUpload(mediaId)`
- `createPost(input, options?)`
- `listPosts(input?)`
- `getPost(postId)`
- `getPostAnalytics(postId, input?)`
- `updatePost(postId, input)`
- `retryPost(postId, input?)` — retries only failed targets and can optionally schedule that retry
- `deletePublishedPost(postId, postAccountId)` — removes one published social post on a public deletion platform while keeping the post2all post
- `deletePost(postId)` — removes the post from post2all; already-published social content remains live
- `cancelPost(postId)`
- `listCommentAutomations(input?)`
- `createCommentAutomation(input, options?)` — comment-to-DM automation on an existing Instagram post, or on all posts with `scope: "account"`
- `getCommentAutomation(automationId)`
- `updateCommentAutomation(automationId, input)` — rules, `enabled` (pause/resume), and `excludedPostIds`
- `deleteCommentAutomation(automationId)`
- `listCommentAutomationDeliveries(automationId, input?)`
- `listInboxConversations(input?)` — DM conversations on Instagram and Bluesky
- `getInboxConversation(conversationId)`
- `updateInboxConversation(conversationId, { status })` — `archived` or `active`
- `listInboxMessages(conversationId, input?)` — newest first
- `sendInboxMessage(conversationId, input, options?)` — DM in an existing conversation; pass `idempotencyKey`
- `markInboxConversationRead(conversationId)`
- `syncInboxConversations(accountId)` — once every 2 minutes per account
- `getInboxUnreadCount(input?)`
- `listInboxComments(input?)` — comments on Instagram, Facebook Pages and Bluesky
- `listInboxCommentPosts(input?)` — posts that have comments
- `getInboxCommentSummary(input?)`
- `replyToInboxComment(commentId, { message }, options?)` — public reply; pass `idempotencyKey`
- `hideInboxComment(commentId)` / `unhideInboxComment(commentId)`
- `setInboxCommentHandled(commentId, handled)`
- `setInboxPostCommentsHandled({ postId, handled, ids? })`
- `deleteInboxComment(commentId)` — deletes the comment on the platform
- `syncInboxComments(accountId)` — once every 60 seconds per account

Use `getPost(postId)` first and check `target.deletion.available`. When it is `false`, `target.deletion.reason` explains why. This runtime state already includes platform rollout, account state, provider IDs, and time limits. Private rollout platforms are never unlocked through API keys.

## Errors

All API and response-validation failures throw `Post2allApiError`. Validation error responses may include field-level issues such as `targets.0.settings.channelId`. `error.details` holds the API's error body. `messagingWindowExpiredAt(error)` reads when the reply window closed from a `MESSAGING_WINDOW_CLOSED` error.

## Changelog

See the repository [changelog](https://github.com/zexahq/post2all-sdk/blob/main/CHANGELOG.md) for versioned SDK and CLI changes, deprecations, and compatibility notes.
