import assert from "node:assert/strict";
import test from "node:test";
import { PUBLIC_PUBLISHING_CONTRACT } from "../dist/generated/publishing-contract.js";
import * as sdkTypes from "../dist/types.js";
import {
  instagramSettingsSchema,
  mastodonSettingsSchema,
  blueskySettingsSchema,
  facebookSettingsSchema,
  threadsSettingsSchema,
  platformSchema,
  postMediaInputSchema,
  postTargetsSchema,
  tiktokSettingsSchema,
  twitterSettingsSchema,
  wircleSettingsSchema,
  youtubeSettingsSchema,
} from "../dist/types.js";

test("generated platform schema contains every published platform", () => {
  assert.equal(platformSchema.parse("bluesky"), "bluesky");
  assert.equal(platformSchema.parse("tiktok"), "tiktok");
  assert.equal(platformSchema.parse("wircle"), "wircle");
});

test("generated Wircle contract exposes the public text and image capabilities", () => {
  const wircle = PUBLIC_PUBLISHING_CONTRACT.platforms.wircle;

  assert.equal(wircle.releaseStatus, "public");
  assert.deepEqual(wircle.capability.postTypes, {
    text: true,
    image: true,
    video: false,
  });
  assert.equal(wircle.capability.text.maxLength, 4000);
  assert.equal(wircle.capability.media.maxImages, 4);
  assert.equal(wircle.capability.media.maxImageBytes, 10 * 1024 * 1024);
  assert.deepEqual(wircleSettingsSchema.parse({}), {});
  assert.throws(() =>
    wircleSettingsSchema.parse({ caption: "not a target setting" }),
  );
  assert.deepEqual(
    postTargetsSchema.parse([
      { platform: "wircle", accountId: "account-wircle-1", settings: {} },
    ]),
    [{ platform: "wircle", accountId: "account-wircle-1", settings: {} }],
  );
});

test("generated Mastodon contract is public with typed settings", () => {
  const mastodon = PUBLIC_PUBLISHING_CONTRACT.platforms.mastodon;

  assert.equal(mastodon.releaseStatus, "public");
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.accounts.platforms.mastodon.releaseStatus,
    "public",
  );
  assert.equal(platformSchema.parse("mastodon"), "mastodon");
  assert.equal(mastodon.publishedDeletion.available, true);
  assert.deepEqual(
    mastodonSettingsSchema.parse({
      mastodonVisibility: "unlisted",
      contentWarning: "cw",
      sensitive: true,
    }),
    { mastodonVisibility: "unlisted", contentWarning: "cw", sensitive: true },
  );
  assert.throws(() =>
    mastodonSettingsSchema.parse({ mastodonVisibility: "direct" }),
  );
  assert.deepEqual(
    postTargetsSchema.parse([
      {
        platform: "mastodon",
        accountId: "account-mastodon-1",
        settings: { mastodonVisibility: "private" },
      },
    ]),
    [
      {
        platform: "mastodon",
        accountId: "account-mastodon-1",
        settings: { mastodonVisibility: "private" },
      },
    ],
  );
});

test("generated settings enforce fixed enum values and field limits", () => {
  assert.equal(
    youtubeSettingsSchema.parse({ privacyStatus: "unlisted" }).privacyStatus,
    "unlisted",
  );
  assert.throws(() =>
    youtubeSettingsSchema.parse({ privacyStatus: "friends" }),
  );
  assert.throws(() => youtubeSettingsSchema.parse({ title: "x".repeat(101) }));
  assert.equal(
    youtubeSettingsSchema.parse({ license: "creativeCommon" }).license,
    "creativeCommon",
  );
  assert.equal(
    twitterSettingsSchema.parse({ replySettings: "verified" }).replySettings,
    "verified",
  );
  assert.throws(() => twitterSettingsSchema.parse({ replySettings: "nobody" }));
});

test("generated contract exposes only public published deletion", () => {
  assert.equal(PUBLIC_PUBLISHING_CONTRACT.version, 5);
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.twitter.publishedDeletion.available,
    true,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.threads.publishedDeletion.available,
    true,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.youtube.publishedDeletion.available,
    false,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.publishedDeletion.available,
    false,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.tiktok.publishedDeletion.available,
    false,
  );
});

test("generated contract exposes Instagram and Facebook Stories", () => {
  const instagram = PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability;
  const facebook = PUBLIC_PUBLISHING_CONTRACT.platforms.facebook.capability;

  assert.equal(instagram.story.media.maxItems, 1);
  assert.equal(instagram.story.media.maxVideoDurationSeconds, 60);
  assert.ok(instagram.story.unsupportedFields.includes("trialReel"));
  assert.ok(!instagram.story.unsupportedFields.includes("altText"));
  assert.equal(facebook.story.media.minVideoHeight, 960);
  assert.ok(facebook.story.unsupportedFields.includes("linkUrl"));
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.twitter.capability.story,
    undefined,
  );
  assert.equal(
    instagramSettingsSchema.parse({ placement: "story" }).placement,
    "story",
  );
  assert.equal(
    facebookSettingsSchema.parse({ placement: "feed" }).placement,
    "feed",
  );
  assert.throws(() => instagramSettingsSchema.parse({ placement: "reel" }));
  assert.throws(() => twitterSettingsSchema.parse({ placement: "story" }));
});

test("generated contract exposes public account connection metadata", () => {
  assert.deepEqual(PUBLIC_PUBLISHING_CONTRACT.accounts.connectionTypes, [
    "oauth",
    "bot_code",
    "api_key",
  ]);
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.accounts.platforms.instagram.connectionType,
    "oauth",
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.accounts.platforms.telegram.connectionType,
    "bot_code",
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.accounts.platforms.wircle.connectionType,
    "api_key",
  );
  assert.ok(
    PUBLIC_PUBLISHING_CONTRACT.accounts.errorCodes.includes(
      "RECONNECT_IDENTITY_MISMATCH",
    ),
  );
});

test("generated contract exposes the public analytics schema metadata", () => {
  assert.equal(PUBLIC_PUBLISHING_CONTRACT.analytics.defaultRangeDays, 30);
  assert.equal(PUBLIC_PUBLISHING_CONTRACT.analytics.maxRangeDays, 90);
  assert.equal(PUBLIC_PUBLISHING_CONTRACT.analytics.maxPostsPageSize, 50);
  assert.ok(PUBLIC_PUBLISHING_CONTRACT.analytics.metricKeys.includes("views"));
  assert.ok(
    PUBLIC_PUBLISHING_CONTRACT.analytics.sortBy.includes("publishedAt"),
  );
  assert.ok(
    PUBLIC_PUBLISHING_CONTRACT.analytics.postTargetStatuses.includes(
      "provider_error",
    ),
  );
});

test("generated contract exposes per-media alt text without target-level alt text", () => {
  assert.deepEqual(
    PUBLIC_PUBLISHING_CONTRACT.platforms.linkedin.capability.media.altText,
    {
      mediaTypes: ["image"],
      maxLength: 4086,
    },
  );
  assert.deepEqual(
    PUBLIC_PUBLISHING_CONTRACT.platforms.threads.capability.media.altText,
    {
      mediaTypes: ["image", "video"],
      maxLength: 1000,
    },
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.twitter.capability.media.altText,
    undefined,
  );
  assert.equal(
    postMediaInputSchema.parse({ id: "media_1", altText: "Dashboard overview" })
      .altText,
    "Dashboard overview",
  );
  assert.throws(() =>
    instagramSettingsSchema.parse({ altText: "legacy target alt" }),
  );
});

test("media items carry tagged people with the API's shape rules", () => {
  assert.deepEqual(
    PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability.media.userTags,
    {
      mediaTypes: ["image", "video"],
      positionRequiredFor: ["image"],
      maxPerPost: 20,
    },
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability.story.media
      .userTags,
    undefined,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.facebook.capability.media.userTags,
    undefined,
  );

  assert.deepEqual(
    postMediaInputSchema.parse({
      id: "media_1",
      altText: "A hike",
      userTags: [{ username: " @NatGeo ", x: 0.32, y: 0.61 }],
    }),
    {
      id: "media_1",
      altText: "A hike",
      userTags: [{ username: "natgeo", x: 0.32, y: 0.61 }],
    },
  );
  assert.deepEqual(
    postMediaInputSchema.parse({
      url: "https://cdn.example.test/clip.mp4",
      userTags: [{ username: "nike" }],
    }).userTags,
    [{ username: "nike" }],
  );
  for (const userTags of [
    [{ username: "not a username" }],
    [{ username: "natgeo", x: 0.5 }],
    [{ username: "natgeo", x: -0.1, y: 0.5 }],
    [{ username: "natgeo", x: 0.5, y: 0.5, label: "extra" }],
    [
      { username: "natgeo", x: 0.1, y: 0.1 },
      { username: "@natgeo", x: 0.2, y: 0.2 },
    ],
  ]) {
    assert.equal(
      postMediaInputSchema.safeParse({ id: "media_1", userTags }).success,
      false,
    );
  }
});

test("generated schemas remain strict and retain dynamic enum validation", () => {
  assert.throws(() => youtubeSettingsSchema.parse({ unknown: true }));
  assert.equal(
    tiktokSettingsSchema.parse({ tiktokPrivacyLevel: "SELF_ONLY" })
      .tiktokPrivacyLevel,
    "SELF_ONLY",
  );
  assert.throws(() =>
    tiktokSettingsSchema.parse({ tiktokPrivacyLevel: "PRIVATE" }),
  );
});

test("public clients reject first comments on YouTube, the only private platform", () => {
  assert.throws(() =>
    youtubeSettingsSchema.parse({ firstComment: "Admin only" }),
  );
  assert.throws(() =>
    youtubeSettingsSchema.parse({ firstCommentDelaySeconds: 0 }),
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.youtube.capability.fields.firstComment,
    undefined,
  );
  assert.equal(
    PUBLIC_PUBLISHING_CONTRACT.platforms.youtube.capability.fields
      .firstCommentDelaySeconds,
    undefined,
  );
});

test("public clients can set first comments on every public platform within the contract limits", () => {
  for (const [platform, schema] of [
    ["instagram", instagramSettingsSchema],
    ["facebook", facebookSettingsSchema],
    ["threads", threadsSettingsSchema],
    ["twitter", twitterSettingsSchema],
    ["bluesky", blueskySettingsSchema],
    ["wircle", wircleSettingsSchema],
  ]) {
    const field =
      PUBLIC_PUBLISHING_CONTRACT.platforms[platform].capability.fields
        .firstComment;
    assert.ok(field, `${platform} exposes firstComment`);
    assert.ok(
      PUBLIC_PUBLISHING_CONTRACT.platforms[platform].capability.fields
        .firstCommentDelaySeconds,
      `${platform} exposes firstCommentDelaySeconds`,
    );
    assert.deepEqual(
      schema.parse({
        firstComment: "Link in comments",
        firstCommentDelaySeconds: 60,
      }),
      { firstComment: "Link in comments", firstCommentDelaySeconds: 60 },
    );
    assert.throws(() =>
      schema.parse({ firstComment: "a".repeat(field.maxLength + 1) }),
    );
    for (const delay of [-1, 1.5, 86401]) {
      assert.throws(() =>
        schema.parse({ firstComment: "Hi", firstCommentDelaySeconds: delay }),
      );
    }
    // A delay without a comment is meaningless.
    assert.throws(() => schema.parse({ firstCommentDelaySeconds: 60 }));
  }
});

test("Instagram locationId accepts digits only", () => {
  const schema = sdkTypes.instagramSettingsSchema;
  assert.deepEqual(schema.parse({ locationId: " 106078429431815 " }), {
    locationId: "106078429431815",
  });
  assert.throws(() => schema.parse({ locationId: "cafe-123" }));
  assert.throws(() => schema.parse({ locationName: "Cafe" }));
  const field =
    PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability.fields.locationId;
  assert.equal(field.label, "Location ID");
  assert.equal(field.digitsOnly, true);
  assert.equal(field.lookup, undefined);
});

function sampleFor(field) {
  switch (field.type) {
    case "boolean":
      return { valid: true, wrong: "yes" };
    case "number":
      return { valid: Math.max(field.minValue ?? 0, 1), wrong: "1" };
    case "tags":
      return { valid: ["a", "b"], wrong: "a,b" };
    case "url":
      return { valid: "https://example.com/x", wrong: 5 };
    case "enum":
      return { valid: field.options?.[0]?.value ?? "x", wrong: 5 };
    default:
      return { valid: field.digitsOnly ? "123" : "text", wrong: 5 };
  }
}

test("every public settings field is typed from the contract (valid value accepted, wrong type rejected)", () => {
  for (const [platform, entry] of Object.entries(
    PUBLIC_PUBLISHING_CONTRACT.platforms,
  )) {
    // Exports are camelCase: `linkedin_page` → `linkedinPageSettingsSchema`.
    const schemaName = `${platform.replace(/_(\w)/g, (_, letter) => letter.toUpperCase())}SettingsSchema`;
    const schema = sdkTypes[schemaName];
    assert.ok(schema, `${platform} settings schema exists`);
    for (const [name, field] of Object.entries(entry.capability.fields)) {
      assert.ok(field.type, `${platform}.${name} declares a field type`);
      if (field.valueSource === "account_discovery") continue;
      const { valid, wrong } = sampleFor(field);
      // The delay is only valid alongside a comment.
      const companion =
        name === "firstCommentDelaySeconds" ? { firstComment: "Hi" } : {};
      assert.doesNotThrow(
        () => schema.parse({ ...companion, [name]: valid }),
        `${platform}.${name} accepts a ${field.type}`,
      );
      assert.throws(
        () => schema.parse({ ...companion, [name]: wrong }),
        `${platform}.${name} rejects a wrongly typed value`,
      );
    }
  }
});

test("publishing without shared content is allowed when every target has its own caption", () => {
  const target = (caption) => ({
    platform: "discord",
    accountId: "acc_discord",
    settings: {
      channelId: "123",
      ...(caption === undefined ? {} : { caption }),
    },
  });
  const now = { delivery: { mode: "now" } };
  assert.doesNotThrow(() =>
    sdkTypes.createPostInputSchema.parse({
      ...now,
      targets: [target("Hello")],
    }),
  );
  assert.throws(() =>
    sdkTypes.createPostInputSchema.parse({
      ...now,
      targets: [target("Hello"), target()],
    }),
  );
  assert.throws(() =>
    sdkTypes.createPostInputSchema.parse({ ...now, targets: [target()] }),
  );
});

test("comment automation capability is static contract metadata", () => {
  assert.deepEqual(sdkTypes.getCommentAutomationCapability("instagram"), {
    available: true,
    reply: ["dm", "public"],
  });
  assert.equal(
    sdkTypes.getCommentAutomationCapability("twitter").available,
    false,
  );
  assert.equal(
    sdkTypes.platformCapabilitySchema.parse(
      PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability,
    ).commentAutomation?.available,
    true,
  );
  for (const key of sdkTypes.COMMENT_AUTOMATION_SETTINGS_KEYS) {
    assert.ok(
      key in PUBLIC_PUBLISHING_CONTRACT.platforms.instagram.capability.fields,
      key,
    );
  }
});
