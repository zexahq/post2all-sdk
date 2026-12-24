import { z } from "zod";
import { PUBLIC_PUBLISHING_CONTRACT } from "./generated/publishing-contract.js";

// ─── Shared post contracts ───────────────────────────────────────────────────

const platformIds = Object.keys(PUBLIC_PUBLISHING_CONTRACT.platforms) as [
  keyof typeof PUBLIC_PUBLISHING_CONTRACT.platforms,
  ...(keyof typeof PUBLIC_PUBLISHING_CONTRACT.platforms)[],
];
export const platformSchema = z.enum(platformIds);
export type Platform = z.infer<typeof platformSchema>;

type ContractFieldValue<C> = C extends { type: "boolean" }
  ? boolean
  : C extends { type: "number" }
    ? number
    : C extends { type: "tags" }
      ? string[]
      : C extends {
            type: "enum";
            options: readonly { value: infer V extends string }[];
          }
        ? V
        : string;

export type PlatformSettingsByPlatform = {
  [P in Platform]: Partial<{
    [K in keyof (typeof PUBLIC_PUBLISHING_CONTRACT.platforms)[P]["capability"]["fields"]]: ContractFieldValue<
      (typeof PUBLIC_PUBLISHING_CONTRACT.platforms)[P]["capability"]["fields"][K]
    >;
  }>;
};

/** Derived composition stored on posts for display/filter; not required on create/update. */
export const postTypeSchema = z.enum(["text", "image", "video", "mixed"]);

export const postStatusSchema = z.enum([
  "draft",
  "scheduled",
  "publishing",
  "published",
  "completed",
  "partially_failed",
  "failed",
]);

function emptyStringToUndefined(value: unknown): unknown {
  return typeof value === "string" && value.trim().length === 0
    ? undefined
    : value;
}

function getDelimitedTagsLength(tags: readonly string[]): number {
  return tags.reduce(
    (total, tag) => total + tag.length + (/\s/.test(tag) ? 2 : 0),
    Math.max(0, tags.length - 1),
  );
}

type GeneratedField = {
  type?: string;
  trim?: boolean;
  emptyAsUndefined?: boolean;
  minLength?: number;
  maxLength?: number;
  /** Characters the platform refuses anywhere in the value (YouTube: `<` and `>`). */
  disallowedCharacters?: string;
  /** The value must be ASCII digits only (a numeric provider ID kept as a string). */
  digitsOnly?: boolean;
  maxCount?: number;
  maxTotalLength?: number;
  minValue?: number;
  maxValue?: number;
  integer?: boolean;
  options?: readonly { value: string; label: string }[];
};

function buildGeneratedFieldSchema(
  name: string,
  config: GeneratedField,
): z.ZodTypeAny {
  let schema: z.ZodTypeAny;
  switch (config.type) {
    case "boolean":
      schema = z.boolean();
      break;
    case "number": {
      let numberSchema = z.number().finite();
      if (config.minValue !== undefined)
        numberSchema = numberSchema.min(config.minValue);
      if (config.maxValue !== undefined)
        numberSchema = numberSchema.max(config.maxValue);
      if (config.integer) numberSchema = numberSchema.int();
      schema = numberSchema;
      break;
    }
    case "tags": {
      let tagsSchema = z.array(z.string().trim().min(1));
      if (config.maxCount !== undefined)
        tagsSchema = tagsSchema.max(config.maxCount);
      schema = config.maxTotalLength
        ? tagsSchema.refine(
            (tags) => getDelimitedTagsLength(tags) <= config.maxTotalLength!,
            `${name} exceed ${config.maxTotalLength} total characters`,
          )
        : tagsSchema;
      break;
    }
    case "url":
      schema = z.string().url();
      break;
    case "enum": {
      const values = config.options?.map((option) => option.value) ?? [];
      schema = values.length
        ? z.enum(values as [string, ...string[]])
        : z.string().trim().min(1);
      break;
    }
    default: {
      let stringSchema = z.string();
      if (config.trim) stringSchema = stringSchema.trim();
      if (config.minLength !== undefined)
        stringSchema = stringSchema.min(config.minLength);
      if (config.maxLength !== undefined)
        stringSchema = stringSchema.max(config.maxLength);
      if (config.digitsOnly) {
        stringSchema = stringSchema.regex(
          /^\d*$/,
          `${name} must contain digits only`,
        );
      }
      const disallowed = config.disallowedCharacters;
      schema = disallowed
        ? stringSchema.refine(
            (value) =>
              ![...disallowed].some((character) => value.includes(character)),
            `${name} cannot contain ${[...disallowed].join(" or ")}`,
          )
        : stringSchema;
    }
  }
  const optional = schema.optional();
  return config.emptyAsUndefined
    ? z.preprocess(emptyStringToUndefined, optional)
    : optional;
}

function buildGeneratedSettingsSchema<P extends Platform>(
  platform: P,
): z.ZodType<PlatformSettingsByPlatform[P]> {
  const fields =
    PUBLIC_PUBLISHING_CONTRACT.platforms[platform].capability.fields;
  return z
    .object(
      Object.fromEntries(
        Object.entries(fields).map(([name, config]) => [
          name,
          buildGeneratedFieldSchema(name, config),
        ]),
      ),
    )
    .strict()
    .superRefine((settings, ctx) => {
      if (settings.firstCommentDelaySeconds && !settings.firstComment)
        ctx.addIssue({
          code: "custom",
          path: ["firstCommentDelaySeconds"],
          message: "Add a first comment before setting a delay",
        });
    }) as z.ZodType<PlatformSettingsByPlatform[P]>;
}

export const twitterSettingsSchema = buildGeneratedSettingsSchema("twitter");

export const linkedinSettingsSchema = buildGeneratedSettingsSchema("linkedin");

export const youtubeSettingsSchema = buildGeneratedSettingsSchema("youtube");

export const instagramSettingsSchema =
  buildGeneratedSettingsSchema("instagram");

export const facebookSettingsSchema = buildGeneratedSettingsSchema("facebook");

export const pinterestSettingsSchema =
  buildGeneratedSettingsSchema("pinterest");

export const threadsSettingsSchema = buildGeneratedSettingsSchema("threads");

export const dribbbleSettingsSchema = buildGeneratedSettingsSchema("dribbble");

export const blueskySettingsSchema = buildGeneratedSettingsSchema("bluesky");

export const telegramSettingsSchema = buildGeneratedSettingsSchema("telegram");

export const discordSettingsSchema = buildGeneratedSettingsSchema("discord");

export const wircleSettingsSchema = buildGeneratedSettingsSchema("wircle");
export const mastodonSettingsSchema = buildGeneratedSettingsSchema("mastodon");
export const slackSettingsSchema = buildGeneratedSettingsSchema("slack");
export const linkedinPageSettingsSchema =
  buildGeneratedSettingsSchema("linkedin_page");

const tiktokPrivacyValues =
  PUBLIC_PUBLISHING_CONTRACT.platforms.tiktok.capability.fields.tiktokPrivacyLevel.options.map(
    (option) => option.value,
  );
export const tiktokPrivacyLevelSchema = z.enum(
  tiktokPrivacyValues as [
    (typeof tiktokPrivacyValues)[number],
    ...(typeof tiktokPrivacyValues)[number][],
  ],
);

export const tiktokSettingsSchema = buildGeneratedSettingsSchema("tiktok");

export type PostTarget = {
  [P in Platform]: {
    platform: P;
    accountId: string;
    settings: PlatformSettingsByPlatform[P];
  };
}[Platform];
export type PostTargetFor<P extends Platform> = Extract<
  PostTarget,
  { platform: P }
>;

function targetSchema<const P extends Platform>(platform: P) {
  return z
    .object({
      platform: z.literal(platform),
      accountId: z.string().min(1),
      settings: buildGeneratedSettingsSchema(platform),
    })
    .strict();
}

const targetSchemas = platformIds.map((platform) => targetSchema(platform));
export const postTargetSchema = z.discriminatedUnion(
  "platform",
  targetSchemas as unknown as [
    (typeof targetSchemas)[number],
    (typeof targetSchemas)[number],
    ...(typeof targetSchemas)[number][],
  ],
) as z.ZodType<PostTarget>;

function addDuplicateTargetIssues(
  targets: PostTarget[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const [index, target] of targets.entries()) {
    if (seen.has(target.accountId)) {
      ctx.addIssue({
        code: "custom",
        path: [index, "accountId"],
        message: `Account ${target.accountId} is included more than once`,
      });
    }
    seen.add(target.accountId);
  }
}

export const postTargetsSchema = z
  .array(postTargetSchema)
  .superRefine(addDuplicateTargetIssues);

export const deliverySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("draft") }).strict(),
  z.object({ mode: z.literal("now") }).strict(),
  z
    .object({
      mode: z.literal("scheduled"),
      scheduledAt: z.string().datetime({ offset: true }),
    })
    .strict(),
]);

const publicHttpsMediaUrlSchema = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === "https:", {
    message: "Media URLs must use HTTPS",
  });

const userTagCoordinateSchema = z.number().finite().min(0).max(1);

/**
 * One person tagged on a media item (Instagram posts, Reels and carousel items; other
 * destinations ignore tags). `x` and `y` are 0–1 fractions of the original image from its
 * top-left corner, sent together. Photos need them; videos take the username only. The
 * per-post limit is `capability.media.userTags.maxPerPost` from the publishing schema.
 */
export const mediaUserTagSchema = z
  .object({
    username: z.preprocess(
      (value) =>
        typeof value === "string"
          ? value.trim().replace(/^@+/, "").toLowerCase()
          : value,
      z.string().regex(/^[a-z0-9._]{1,30}$/, {
        message:
          "Use an Instagram username: up to 30 letters, numbers, periods or underscores",
      }),
    ),
    x: userTagCoordinateSchema.optional(),
    y: userTagCoordinateSchema.optional(),
  })
  .strict()
  .superRefine((tag, ctx) => {
    if ((tag.x === undefined) !== (tag.y === undefined)) {
      ctx.addIssue({
        code: "custom",
        path: [tag.x === undefined ? "x" : "y"],
        message: "Send x and y together, or neither",
      });
    }
  });

export const mediaUserTagsSchema = z
  .array(mediaUserTagSchema)
  .superRefine((tags, ctx) => {
    const seen = new Set<string>();
    for (const [index, tag] of tags.entries()) {
      if (seen.has(tag.username)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "username"],
          message: `@${tag.username} is tagged more than once on this media item`,
        });
      }
      seen.add(tag.username);
    }
  });

export const postMediaInputSchema = z.union([
  z
    .object({
      id: z.string().min(1),
      url: z.never().optional(),
      altText: z.string().optional(),
      userTags: mediaUserTagsSchema.optional(),
    })
    .strict(),
  z
    .object({
      id: z.never().optional(),
      url: publicHttpsMediaUrlSchema,
      altText: z.string().optional(),
      userTags: mediaUserTagsSchema.optional(),
    })
    .strict(),
]);

/**
 * Shared content is optional when every target carries its own caption: each platform
 * publishes `settings.caption` in place of the shared text.
 */
function everyTargetHasCaption(
  targets: readonly { settings?: object | undefined }[] | undefined,
): boolean {
  return (
    (targets?.length ?? 0) > 0 &&
    targets!.every((target) => {
      const caption = (target.settings as { caption?: unknown } | undefined)
        ?.caption;
      return typeof caption === "string" && caption.trim().length > 0;
    })
  );
}

function addPostContentIssues(
  value: {
    content?: string;
    media?: z.infer<typeof postMediaInputSchema>[];
    mediaIds?: string[];
    targets?: readonly { settings?: object | undefined }[];
  },
  ctx: z.RefinementCtx,
  requireComplete: boolean,
): void {
  if (!requireComplete) return;
  const hasMedia =
    (value.media?.length ?? 0) > 0 || (value.mediaIds?.length ?? 0) > 0;
  if (
    !hasMedia &&
    !value.content?.trim() &&
    !everyTargetHasCaption(value.targets)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["content"],
      message: "Content or media is required",
    });
  }
}

export const createPostInputSchema = z
  .object({
    content: z.string().optional(),
    media: z.array(postMediaInputSchema).optional(),
    mediaIds: z.array(z.string().min(1)).optional(),
    targets: postTargetsSchema.default([]),
    delivery: deliverySchema.default({ mode: "draft" }),
  })
  .strict()
  .superRefine((value, ctx) => {
    addPostContentIssues(value, ctx, value.delivery.mode !== "draft");
    if ((value.media?.length ?? 0) > 0 && (value.mediaIds?.length ?? 0) > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["media"],
        message: "Use media or mediaIds, not both",
      });
    }
    if (value.delivery.mode !== "draft" && value.targets.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["targets"],
        message:
          "At least one target is required to schedule or publish a post",
      });
    }
  });

export const updatePostInputSchema = z
  .object({
    content: z.string().optional(),
    media: z.array(postMediaInputSchema).optional(),
    mediaIds: z.array(z.string().min(1)).optional(),
    targets: postTargetsSchema.optional(),
    delivery: deliverySchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.media !== undefined && value.mediaIds !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["media"],
        message: "Use media or mediaIds, not both",
      });
    }
    if (
      value.media !== undefined ||
      value.mediaIds !== undefined ||
      value.content !== undefined
    ) {
      addPostContentIssues(
        value,
        ctx,
        value.delivery?.mode !== undefined && value.delivery.mode !== "draft",
      );
    }
    if (
      value.delivery?.mode !== undefined &&
      value.delivery.mode !== "draft" &&
      value.targets?.length === 0
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["targets"],
        message:
          "At least one target is required to schedule or publish a post",
      });
    }
  });

export const retryPostInputSchema = z
  .object({
    scheduledAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const listPostsInputSchema = z
  .object({
    page: z.number().int().min(1).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    status: postStatusSchema.optional(),
  })
  .strict();

// ─── Media upload contracts ──────────────────────────────────────────────────

export const createMediaUploadInputSchema = z
  .object({
    filename: z.string().min(1),
    contentType: z
      .string()
      .regex(/^(image|video)\/[a-zA-Z0-9.+-]+$/, "Must be image/* or video/*"),
    fileSize: z.number().int().positive(),
  })
  .strict();

export const uploadMediaFromUrlInputSchema = z
  .object({
    url: publicHttpsMediaUrlSchema,
    filename: z.string().min(1).max(255).optional(),
  })
  .strict();

// ─── Account responses ───────────────────────────────────────────────────────

export const socialAccountSchema = z.object({
  id: z.string(),
  profileId: z.string().nullable().optional(),
  platform: platformSchema,
  platformAccountId: z.string(),
  username: z.string().nullable(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  status: z.enum(["active", "expired", "revoked", "error"]).or(z.string()),
  lastError: z.string().nullable().optional(),
  reconnectable: z.boolean().optional(),
  connectionType: z
    .enum(PUBLIC_PUBLISHING_CONTRACT.accounts.connectionTypes)
    .optional(),
  supportedPostTypes: z.object({
    text: z.boolean(),
    image: z.boolean(),
    video: z.boolean(),
  }),
  createdAt: z.string(),
});

export const listAccountsResponseSchema = z.object({
  accounts: z.array(socialAccountSchema),
});

const publicAccountConnectionContract = PUBLIC_PUBLISHING_CONTRACT.accounts;

export const accountConnectionTypeSchema = z.enum(
  publicAccountConnectionContract.connectionTypes,
);
export const accountConnectionStatusSchema = z.enum(
  publicAccountConnectionContract.connectionStatuses,
);
export const accountConnectionErrorCodeSchema = z.enum(
  publicAccountConnectionContract.errorCodes,
);

const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export const accountRedirectUrlSchema = z
  .string()
  .max(publicAccountConnectionContract.redirectUrlMaxLength)
  .url()
  .superRefine((value, ctx) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      ctx.addIssue({ code: "custom", message: "Redirect URL is invalid" });
      return;
    }
    if (url.username || url.password) {
      ctx.addIssue({
        code: "custom",
        message: "Redirect URL must not contain credentials",
      });
    }
    if (url.hash) {
      ctx.addIssue({
        code: "custom",
        message: "Redirect URL must not contain a fragment",
      });
    }
    if (url.protocol === "https:") return;
    if (url.protocol === "http:" && loopbackHosts.has(url.hostname)) return;
    ctx.addIssue({
      code: "custom",
      message:
        "Redirect URL must use HTTPS, except HTTP loopback URLs for local development",
    });
  });

export const wircleAccountCredentialsSchema = z
  .object({
    apiKey: z.string().min(1),
    profileHandle: z.string().min(1),
  })
  .strict();

const oauthAccountConnectInputSchema = z
  .object({
    redirectUrl: accountRedirectUrlSchema.optional(),
    handle: z.string().min(1).max(253).optional(),
  })
  .strict();

export const instagramConnectionMethodSchema = z.enum(
  publicAccountConnectionContract.platforms.instagram.connectionMethods,
);
export type InstagramConnectionMethod = z.infer<
  typeof instagramConnectionMethodSchema
>;

const instagramAccountConnectInputSchema =
  oauthAccountConnectInputSchema.extend({
    connectionMethod: instagramConnectionMethodSchema.optional(),
  });

const telegramAccountConnectInputSchema = z.object({}).strict();
const wircleAccountConnectInputSchema = z
  .object({ credentials: wircleAccountCredentialsSchema })
  .strict();

export function accountConnectInputSchema(platform: Platform) {
  if (platform === "telegram") return telegramAccountConnectInputSchema;
  if (platform === "wircle") return wircleAccountConnectInputSchema;
  if (platform === "instagram") return instagramAccountConnectInputSchema;
  return oauthAccountConnectInputSchema;
}

export const accountReconnectInputSchema = z
  .object({
    redirectUrl: accountRedirectUrlSchema.optional(),
    handle: z.string().min(1).max(253).optional(),
    credentials: wircleAccountCredentialsSchema.optional(),
  })
  .strict();

export const accountPlatformSchema = z.object({
  platform: platformSchema,
  name: z.string(),
  authType: z.enum(["oauth", "bot", "api_key"]),
  connectionType: accountConnectionTypeSchema,
  releaseStatus: z.string(),
  canConnect: z.boolean(),
  supportsReconnect: z.boolean(),
  requiresBrowser: z.boolean(),
  connectionMethods: z.array(instagramConnectionMethodSchema).optional(),
});

export const accountPlatformsResponseSchema = z.object({
  platforms: z.array(accountPlatformSchema),
  usage: z.object({
    totalConnected: z.number().int().nonnegative(),
    maxConnectedAccounts: z.number().int().nonnegative(),
    remainingSlots: z.number().int().nonnegative(),
    canConnectMore: z.boolean(),
  }),
});

export const accountConnectionStartSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("oauth"),
    connectionId: z.string(),
    authorizationUrl: z.string().url(),
    expiresAt: z.string(),
  }),
  z.object({
    type: z.literal("bot_code"),
    connectionId: z.string(),
    code: z.string(),
    botUsername: z.string(),
    expiresAt: z.string(),
  }),
  z.object({
    type: z.literal("api_key"),
    connectionId: z.string(),
    status: z.literal("connected"),
    accountIds: z.array(z.string()).min(1),
  }),
]);

export const accountConnectionResponseSchema = z.object({
  connectionId: z.string(),
  profileId: z.string().nullable().optional(),
  platform: platformSchema,
  type: accountConnectionTypeSchema,
  status: accountConnectionStatusSchema,
  expiresAt: z.string(),
  accountIds: z.array(z.string()),
  error: z
    .object({
      code: accountConnectionErrorCodeSchema,
      message: z.string(),
    })
    .nullable(),
});

export const getAccountResponseSchema = z.object({
  account: socialAccountSchema,
});
export const disconnectAccountResponseSchema = z.object({
  success: z.literal(true),
});

// ─── Profiles ────────────────────────────────────────────────────────────────

export const profileNameSchema = z.string().trim().min(1).max(120);
export const profileExternalIdSchema = z.string().trim().min(1).max(255);
export const profileMetadataSchema = z.record(z.string(), z.unknown());

export const createProfileInputSchema = z
  .object({
    name: profileNameSchema,
    externalId: profileExternalIdSchema.optional(),
    metadata: profileMetadataSchema.optional(),
  })
  .strict();

export const updateProfileInputSchema = z
  .object({
    name: profileNameSchema.optional(),
    externalId: profileExternalIdSchema.nullable().optional(),
    metadata: profileMetadataSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.externalId !== undefined ||
      value.metadata !== undefined,
    { message: "At least one profile field must be provided" },
  );

export const profileSchema = z.object({
  id: z.string(),
  name: z.string(),
  externalId: z.string().nullable(),
  metadata: profileMetadataSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const profileResponseSchema = z.object({ profile: profileSchema });
export const profileListResponseSchema = z.object({
  profiles: z.array(profileSchema),
});
export const profileDeleteResponseSchema = z.object({
  success: z.literal(true),
});

// ─── Analytics contracts ────────────────────────────────────────────────────

const publicAnalyticsContract = PUBLIC_PUBLISHING_CONTRACT.analytics;

const analyticsDateStringSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
    );
  }, "Invalid calendar date");

/** Public analytics request limits (one listing covers at most `maxRangeDays`). */
export const ANALYTICS_LIMITS = {
  defaultRangeDays: publicAnalyticsContract.defaultRangeDays,
  maxRangeDays: publicAnalyticsContract.maxRangeDays,
  maxPostsPageSize: publicAnalyticsContract.maxPostsPageSize,
} as const;

export const analyticsSortBySchema = z.enum(publicAnalyticsContract.sortBy);

export const analyticsSortDirectionSchema = z.enum(
  publicAnalyticsContract.sortDirections,
);

export const accountAnalyticsInputSchema = z
  .object({
    startDate: analyticsDateStringSchema.optional(),
    endDate: analyticsDateStringSchema.optional(),
    refresh: z.boolean().optional(),
  })
  .strict();

export const accountAnalyticsPostsInputSchema = accountAnalyticsInputSchema
  .extend({
    cursor: z.string().min(1).max(2000).optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(publicAnalyticsContract.maxPostsPageSize)
      .optional(),
    sortBy: analyticsSortBySchema.optional(),
    sortDirection: analyticsSortDirectionSchema.optional(),
  })
  .strict();

export const postAnalyticsInputSchema = z
  .object({ refresh: z.boolean().optional() })
  .strict();

export const analyticsMetricSchema = z.object({
  key: z.enum(publicAnalyticsContract.metricKeys).or(z.string()),
  value: z.number(),
  sourceMetric: z.string(),
});

export const analyticsMetricDefinitionSchema = z.object({
  key: z.string(),
  label: z.string(),
  description: z.string(),
  group: z.enum(publicAnalyticsContract.metricGroups).or(z.string()),
  format: z.enum(publicAnalyticsContract.metricFormats).or(z.string()),
  account: z.boolean(),
  post: z.boolean(),
  series: z.boolean(),
});

export const analyticsCapabilitiesSchema = z.object({
  accountOverview: z.boolean(),
  accountTimeSeries: z.boolean(),
  postMetrics: z.boolean(),
  accountPostListing: z.boolean(),
  accountMetricKeys: z.array(
    z.enum(publicAnalyticsContract.metricKeys).or(z.string()),
  ),
  postMetricKeys: z.array(
    z.enum(publicAnalyticsContract.metricKeys).or(z.string()),
  ),
  accountMetricDefinitions: z.array(analyticsMetricDefinitionSchema),
  postMetricDefinitions: z.array(analyticsMetricDefinitionSchema),
});

export const analyticsAccountSchema = z.object({
  id: z.string(),
  platform: platformSchema.or(z.string()),
  username: z.string().nullable(),
  displayName: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  status: z.string(),
});

export const analyticsRangeSchema = z.object({
  startDate: analyticsDateStringSchema,
  endDate: analyticsDateStringSchema,
});

export const analyticsComparisonSchema = z.object({
  previousValue: z.number(),
  delta: z.number(),
  percent: z.number().optional(),
  unit: z.enum(publicAnalyticsContract.comparisonUnits),
});

export const accountAnalyticsResponseSchema = z.object({
  status: z.enum(publicAnalyticsContract.accountStatuses).or(z.string()),
  account: analyticsAccountSchema,
  range: analyticsRangeSchema,
  capabilities: analyticsCapabilitiesSchema,
  metrics: z.array(analyticsMetricSchema),
  series: z.array(
    z.object({
      date: analyticsDateStringSchema,
      metrics: z.array(analyticsMetricSchema),
    }),
  ),
  fetchedAt: z.string().nullable(),
  comparisons: z.record(z.string(), analyticsComparisonSchema),
  comparisonRange: analyticsRangeSchema.nullable(),
  message: z.string().optional(),
});

export const accountAnalyticsPostSchema = z.object({
  platformPostId: z.string(),
  publishedAt: z.string(),
  content: z.string().nullable(),
  mediaType: z.enum(publicAnalyticsContract.postMediaTypes).nullable(),
  thumbnailUrl: z.string().nullable().optional(),
  platformPostUrl: z.string().nullable().optional(),
  metrics: z.array(analyticsMetricSchema),
  origin: z.enum(["post2all", "external"]),
  postId: z.string().optional(),
  postAccountId: z.string().optional(),
  analyticsAvailable: z.boolean(),
});

export const accountAnalyticsPostsResponseSchema = z.object({
  status: z.enum(publicAnalyticsContract.accountPostStatuses).or(z.string()),
  account: analyticsAccountSchema,
  range: analyticsRangeSchema,
  capabilities: analyticsCapabilitiesSchema,
  posts: z.array(accountAnalyticsPostSchema),
  pagination: z.object({
    limit: z.number(),
    postCount: z.number().nullable(),
    hasMore: z.boolean(),
    nextCursor: z.string().nullable().optional(),
  }),
  message: z.string().optional(),
});

export const postAnalyticsTargetSchema = z.object({
  postAccountId: z.string(),
  account: analyticsAccountSchema.nullable(),
  platform: platformSchema.or(z.string()),
  deliveryStatus: z.string(),
  platformPostId: z.string().nullable(),
  platformPostUrl: z.string().nullable(),
  publishedAt: z.string().nullable(),
  analyticsStatus: z
    .enum(publicAnalyticsContract.postTargetStatuses)
    .or(z.string()),
  analyticsAvailable: z.boolean(),
  capabilities: analyticsCapabilitiesSchema.nullable(),
  metrics: z.array(analyticsMetricSchema),
  message: z.string().optional(),
});

export const postAnalyticsResponseSchema = z.object({
  postId: z.string(),
  targets: z.array(postAnalyticsTargetSchema),
});

/**
 * Discovery and lookup keys stay open strings at runtime so a newer API never breaks an older
 * SDK; the known keys keep their literal types for autocomplete.
 */
const discoveryKeySchema = z.union([
  z.enum(["destinations", "boards", "creatorInfo"]),
  z.string(),
]);
const lookupKeySchema = z.union([z.enum(["reelAudio"]), z.string()]);

const platformFieldCapabilitySchema = z
  .object({
    enabled: z.boolean().optional(),
    required: z.boolean().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    disallowedCharacters: z.string().optional(),
    digitsOnly: z.boolean().optional(),
    maxCount: z.number().optional(),
    maxTotalLength: z.number().optional(),
    label: z.string().optional(),
    description: z.string().optional(),
    type: z
      .enum(["text", "url", "boolean", "enum", "tags", "number"])
      .optional(),
    valueSource: z
      .enum(["free_text", "static_enum", "account_discovery"])
      .optional(),
    options: z
      .array(z.object({ value: z.string(), label: z.string() }))
      .optional(),
    discoveryKey: discoveryKeySchema.optional(),
    /** Fill this field from the matching publishing-options lookup (for example reelAudio). */
    lookup: lookupKeySchema.optional(),
    defaultValue: z.union([z.string(), z.boolean(), z.number()]).optional(),
  })
  .passthrough();

const platformMediaCapabilitySchema = z
  .object({
    required: z.boolean().optional(),
    minImages: z.number().optional(),
    maxImages: z.number().optional(),
    minVideos: z.number().optional(),
    maxVideos: z.number().optional(),
    maxItems: z.number().optional(),
    allowMixedMedia: z.boolean().optional(),
    allowedMimeTypes: z.array(z.string()).optional(),
    /** Video codecs the platform processes, such as `h264` on X. Absent means any. */
    allowedVideoCodecs: z.array(z.string()).optional(),
    maxImageBytes: z.number().optional(),
    maxVideoBytes: z.number().optional(),
    maxTotalBytes: z.number().optional(),
    requiredImageDimensions: z
      .array(z.object({ width: z.number(), height: z.number() }))
      .optional(),
    altText: z
      .object({
        mediaTypes: z.array(z.enum(["image", "video"])),
        maxLength: z.number(),
      })
      .optional(),
    /** Present when media items may carry `userTags` (Instagram posts and Reels). */
    userTags: z
      .object({
        mediaTypes: z.array(z.enum(["image", "video"])),
        positionRequiredFor: z.array(z.enum(["image", "video"])),
        maxPerPost: z.number(),
      })
      .optional(),
    description: z.string(),
  })
  .passthrough();

export const commentAutomationCapabilitySchema = z.object({
  available: z.boolean(),
  reply: z.array(z.string()),
});

export const platformCapabilitySchema = z
  .object({
    postTypes: z.object({
      text: z.boolean(),
      image: z.boolean(),
      video: z.boolean(),
    }),
    /** `maxLinks`: most different links one post may contain (Threads: 5). */
    text: z.object({ maxLength: z.number(), maxLinks: z.number().optional() }),
    media: platformMediaCapabilitySchema.optional(),
    fields: z.record(z.string(), platformFieldCapabilitySchema).optional(),
    /** Comment automations (comment → DM and/or public reply); `available` on Instagram. */
    commentAutomation: commentAutomationCapabilitySchema.optional(),
    /** Present on Instagram and Facebook: limits for `settings.placement: "story"`. */
    story: z
      .object({
        media: platformMediaCapabilitySchema,
        unsupportedFields: z.array(z.string()),
        description: z.string(),
      })
      .optional(),
  })
  .passthrough();

export const platformDestinationSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(["text", "announcement"]),
  parentId: z.string().nullable().optional(),
});

export const pinterestBoardSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export const tiktokCreatorInfoSchema = z
  .object({
    creator_avatar_url: z.string().optional(),
    creator_username: z.string().optional(),
    creator_nickname: z.string().optional(),
    privacy_level_options: z.array(tiktokPrivacyLevelSchema).optional(),
    comment_disabled: z.boolean().optional(),
    duet_disabled: z.boolean().optional(),
    stitch_disabled: z.boolean().optional(),
    max_video_post_duration_sec: z.number().optional(),
  })
  .passthrough();

export const getAccountPublishingOptionsResponseSchema = z.object({
  accountId: z.string(),
  platform: platformSchema,
  name: z.string(),
  capability: platformCapabilitySchema,
  boards: z.array(pinterestBoardSchema).optional(),
  destinations: z.array(platformDestinationSchema).optional(),
  creatorInfo: tiktokCreatorInfoSchema.optional(),
});

export const reelAudioTypeSchema = z.enum(["music", "original_sound"]);

/** Searches Instagram audio for Reels; no query returns trending audio. */
export const reelAudioSearchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  audioType: reelAudioTypeSchema.optional(),
});

export const reelAudioOptionSchema = z.object({
  id: z.string(),
  title: z.string(),
  artist: z.string().nullable(),
  imageUrl: z.string().nullable(),
  durationMs: z.number().nullable(),
  /** Temporary preview file; Meta expires it after about 1.5 days. */
  previewUrl: z.string().nullable(),
});

export const publishingOptionsResponseSchema = z.object({
  accounts: z.array(
    z.object({
      accountId: z.string(),
      platform: platformSchema,
      boards: z.array(pinterestBoardSchema).optional(),
      destinations: z.array(platformDestinationSchema).optional(),
      creatorInfo: tiktokCreatorInfoSchema.optional(),
      /** Present when reelAudioSearch was sent and the account has the reelAudio lookup. */
      reelAudio: z.array(reelAudioOptionSchema).optional(),
    }),
  ),
});

export const publishingSchemaResponseSchema = z.object({
  guide: z.object({
    workflow: z.string(),
    media: z.string(),
    accountOptions: z.string(),
  }),
  accounts: z.array(
    z.object({
      accountId: z.string(),
      platform: platformSchema,
      name: z.string(),
      capability: platformCapabilitySchema,
      firstComment: z
        .object({ available: z.boolean(), reason: z.string().nullable() })
        .optional(),
      discoveries: z.array(discoveryKeySchema),
      /** Search-backed lookups; request them through getPublishingOptions searches. */
      lookups: z.array(lookupKeySchema).optional(),
    }),
  ),
});

export const creditBillingResponseSchema = z.object({
  organizationType: z.literal("credit"),
  currency: z.literal("USD"),
  status: z.enum(["active", "suspended", "disabled"]),
  hasAccess: z.boolean(),
  balanceMicros: z.number().int(),
  meteredThrough: z.string().nullable(),
  connectedAccountCount: z.number().int().nonnegative(),
  marginalMonthlyPriceMicros: z.number().int().nonnegative(),
  projectedMonthlyMicros: z.number().int().nonnegative(),
  projectedDailyMicros: z.number().int().nonnegative(),
  xUsage: z.object({
    periodStart: z.string(),
    periodEnd: z.string(),
    spendMicros: z.number().int().nonnegative(),
    spendAlertMicros: z.number().int().positive().nullable(),
    operations: z.object({
      contentCreate: z.object({
        count: z.number().int().nonnegative(),
        spendMicros: z.number().int().nonnegative(),
      }),
      contentCreateWithUrl: z.object({
        count: z.number().int().nonnegative(),
        spendMicros: z.number().int().nonnegative(),
      }),
    }),
  }),
});

export const xApiPricingResponseSchema = z.object({
  currency: z.literal("USD"),
  markupPercent: z.literal(0),
  source: z.url(),
  lastVerified: z.string(),
  operations: z.array(
    z.object({
      operation: z.enum(["content_create", "content_create_with_url"]),
      displayName: z.string(),
      priceMicros: z.number().int().positive(),
    }),
  ),
});

export const usageForecastLimitSchema = z.object({
  kind: z.enum(["trial_posts", "x_post_units"]).or(z.string()),
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  scheduled: z.number().int().nonnegative(),
  needed: z.number().int().nonnegative(),
  remainingNow: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
  projectedFailures: z.number().int().nonnegative(),
  targetCount: z.number().int().nonnegative(),
  linkTargetCount: z.number().int().nonnegative(),
});

/** `GET /api/v1/usage`: trial and X allowance, scheduled demand, and projected failures. */
export const usageForecastResponseSchema = z.discriminatedUnion("applicable", [
  z.object({
    applicable: z.literal(false),
    reason: z.enum(["credit_workspace", "no_active_plan"]).or(z.string()),
    organizationType: z.enum(["standard", "credit"]),
    warnings: z.array(z.string()),
  }),
  z.object({
    applicable: z.literal(true),
    organizationType: z.literal("standard"),
    isTrialing: z.boolean(),
    period: z.object({ start: z.string(), end: z.string() }),
    xLinkPostUnits: z.number().int().positive(),
    limits: z.array(usageForecastLimitSchema),
    upgradeUrl: z.string(),
    warnings: z.array(z.string()),
  }),
]);

export const publishingLimitsRequestSchema = z
  .object({ accountIds: z.array(z.string().min(1)).min(1).max(50) })
  .strict()
  .refine(
    (value) => new Set(value.accountIds).size === value.accountIds.length,
    {
      path: ["accountIds"],
      message: "accountIds must not contain duplicates",
    },
  );

const publishingLimitWindowSchema = z.object({
  limit: z.number().int().nonnegative(),
  used: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
});

export const publishingLimitsResponseSchema = z.object({
  organizationType: z.literal("credit"),
  enforcement: z.literal("defer"),
  snapshotAt: z.string(),
  accounts: z.array(
    z.object({
      accountId: z.string(),
      platform: platformSchema,
      rollingHour: publishingLimitWindowSchema,
      rolling24Hours: publishingLimitWindowSchema,
      availableNow: z.boolean(),
      nextAvailableAt: z.string().nullable(),
    }),
  ),
});

// Credit-organization webhook delivery contracts.
export const WEBHOOK_EVENT_TYPES = [
  "account.connected",
  "account.reconnect_required",
  "account.disconnected",
  "post.created",
  "post.scheduled",
  "post.target.published",
  "post.target.uploaded",
  "post.target.failed",
  "post.target.deferred",
  "post.published",
  "post.completed",
  "post.partially_failed",
  "post.failed",
  "post.cancelled",
  "billing.balance_low",
  "billing.x_spend_80",
  "billing.x_spend_100",
  "billing.suspended",
  "billing.restored",
  "comment.received",
  "message.received",
  "message.sent",
] as const;

export const webhookEventTypeSchema = z.enum(WEBHOOK_EVENT_TYPES);

export const webhookEventEnvelopeSchema = z.object({
  id: z.string(),
  type: webhookEventTypeSchema.or(z.literal("webhook.test")),
  apiVersion: z.literal("2026-09-01"),
  createdAt: z.string(),
  organizationId: z.string(),
  profileId: z.string().nullable(),
  data: z.record(z.string(), z.unknown()),
});

// ─── Post responses ──────────────────────────────────────────────────────────

export const postMediaSchema = z
  .object({
    id: z.string().optional(),
    type: z.enum(["image", "video"]).or(z.string()),
    path: z.string(),
    url: z.string().optional(),
    key: z.string().optional(),
    altText: z.string().optional(),
    /** People tagged on this item, positioned on the original image. Omitted when none. */
    userTags: z
      .array(
        z.object({
          username: z.string(),
          x: z.number().optional(),
          y: z.number().optional(),
        }),
      )
      .optional(),
    thumbnail: z.string().optional(),
    thumbnailUrl: z.string().optional(),
    thumbnailTimestamp: z.number().optional(),
    position: z.number().optional(),
    available: z.boolean().optional(),
    mimeType: z.string().optional(),
    sizeBytes: z.number().optional(),
    width: z.number().optional(),
    height: z.number().optional(),
  })
  .passthrough();

export const publishedDeletionReasonSchema = z.enum([
  "not_published",
  "already_deleted",
  "not_supported",
  "not_available",
  "time_limit_expired",
  "account_disconnected",
]);

export const postResponseTargetSchema = z
  .object({
    id: z.string(),
    accountId: z.string().nullable(),
    platform: platformSchema.or(z.string()),
    settings: z.record(z.string(), z.unknown()),
    platformAccountId: z.string().nullable().optional(),
    username: z.string().nullable().optional(),
    displayName: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    disconnected: z.boolean().optional(),
    status: z
      .enum(["pending", "publishing", "published", "uploaded", "failed"])
      .or(z.string())
      .optional(),
    deletion: z
      .object({
        available: z.boolean(),
        reason: publishedDeletionReasonSchema.nullable(),
      })
      .optional(),
    platformPostId: z.string().nullable().optional(),
    platformPostUrl: z.string().nullable().optional(),
    providerStatus: z.string().nullable().optional(),
    providerFailReason: z.string().nullable().optional(),
    firstComment: z
      .object({
        status: z.enum([
          "pending",
          "sending",
          "sent",
          "failed",
          "cancelled",
          "unknown",
        ]),
        dueAt: z.string().nullable(),
        sentAt: z.string().nullable(),
        platformCommentId: z.string().nullable(),
        error: z.string().nullable(),
      })
      .nullable()
      .optional(),
    error: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
  })
  .passthrough();

export const listPostsItemSchema = z.object({
  id: z.string(),
  profileId: z.string().nullable().optional(),
  content: z.string().nullable().optional(),
  status: postStatusSchema.or(z.string()),
  scheduledAt: z.string().nullable().optional(),
  publishedAt: z.string().nullable().optional(),
  createdAt: z.string(),
  targets: z.array(postResponseTargetSchema),
});

export const listPostsResponseSchema = z.object({
  posts: z.array(listPostsItemSchema),
  pagination: z.object({
    page: z.number(),
    limit: z.number(),
    hasMore: z.boolean(),
  }),
});

export const getPostResponseSchema = z.object({
  post: z.object({
    id: z.string(),
    profileId: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
    media: z.array(postMediaSchema),
    status: postStatusSchema.or(z.string()),
    scheduledAt: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string().nullable().optional(),
    targets: z.array(postResponseTargetSchema),
  }),
});

/**
 * Non-blocking usage warnings on create/update: scheduled posts projected to fail at publish time
 * because the trial's successful-post limit or the X post allowance runs out. Absent when none.
 */
export const postUsageWarningsSchema = z.array(z.string()).optional();

export const createPostResponseSchema = z.object({
  post: z.object({
    id: z.string(),
    profileId: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
    status: postStatusSchema.or(z.string()),
    scheduledAt: z.string().nullable().optional(),
    createdAt: z.string(),
    mediaCount: z.number(),
    targetCount: z.number(),
    targets: z.array(postResponseTargetSchema),
  }),
  warnings: postUsageWarningsSchema,
});

export const updatePostResponseSchema = z.object({
  post: z.object({
    id: z.string(),
    profileId: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
    status: postStatusSchema.or(z.string()),
    scheduledAt: z.string().nullable().optional(),
    publishedAt: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string().nullable().optional(),
  }),
  warnings: postUsageWarningsSchema,
});

export const retryPostResponseSchema = z.object({
  retry: z.object({
    postId: z.string(),
    status: z.enum(["publishing", "scheduled"]),
    failedTargetCount: z.number().int().nonnegative(),
  }),
});

export const deletePostResponseSchema = z.object({ success: z.boolean() });

export const firstCommentActionResponseSchema = z.object({
  success: z.boolean(),
});

export const deletePublishedPostResponseSchema = z.object({
  success: z.boolean(),
  status: z.enum(["deleted", "already_deleted"]),
});

export const cancelPostResponseSchema = z.object({
  post: z.object({
    id: z.string(),
    profileId: z.string().nullable().optional(),
    content: z.string().nullable().optional(),
    status: postStatusSchema.or(z.string()),
    scheduledAt: z.string().nullable().optional(),
    createdAt: z.string(),
    updatedAt: z.string().nullable().optional(),
  }),
});

export const createMediaUploadResponseSchema = z.object({
  upload: z.object({
    mediaId: z.string(),
    uploadUrl: z.string(),
    objectKey: z.string(),
    publicUrl: z.string(),
    expiresIn: z.number(),
  }),
});

export const confirmMediaUploadResponseSchema = z.object({
  media: z.object({
    id: z.string(),
    type: z.enum(["image", "video"]),
    sizeBytes: z.number(),
    originalFileName: z.string().nullable(),
  }),
});

export const uploadMediaFromUrlResponseSchema = z.object({
  media: z.object({
    id: z.string(),
    source: z.literal("managed"),
    type: z.enum(["image", "video"]),
    sizeBytes: z.number(),
    publicUrl: z.string().url(),
  }),
});

// ─── Public types ────────────────────────────────────────────────────────────

export type PostType = z.infer<typeof postTypeSchema>;
export type PostStatus = z.infer<typeof postStatusSchema>;
export type Delivery = z.infer<typeof deliverySchema>;
export type PostMediaInput = z.infer<typeof postMediaInputSchema>;
export type MediaUserTag = z.infer<typeof mediaUserTagSchema>;
export type TwitterSettings = z.infer<typeof twitterSettingsSchema>;
export type LinkedinSettings = z.infer<typeof linkedinSettingsSchema>;
export type YoutubeSettings = z.infer<typeof youtubeSettingsSchema>;
export type InstagramSettings = z.infer<typeof instagramSettingsSchema>;
export type FacebookSettings = z.infer<typeof facebookSettingsSchema>;
export type PinterestSettings = z.infer<typeof pinterestSettingsSchema>;
export type ThreadsSettings = z.infer<typeof threadsSettingsSchema>;
export type DribbbleSettings = z.infer<typeof dribbbleSettingsSchema>;
export type BlueskySettings = z.infer<typeof blueskySettingsSchema>;
export type TelegramSettings = z.infer<typeof telegramSettingsSchema>;
export type DiscordSettings = z.infer<typeof discordSettingsSchema>;
export type TiktokSettings = z.infer<typeof tiktokSettingsSchema>;
export type WircleSettings = z.infer<typeof wircleSettingsSchema>;
export type MastodonSettings = z.infer<typeof mastodonSettingsSchema>;
export type SlackSettings = z.infer<typeof slackSettingsSchema>;
export type LinkedinPageSettings = z.infer<typeof linkedinPageSettingsSchema>;

export type SocialAccount = z.infer<typeof socialAccountSchema>;
export type AccountPlatform = z.infer<typeof accountPlatformSchema>;
export type AccountPlatformsResponse = z.infer<
  typeof accountPlatformsResponseSchema
>;
export type AccountConnectionStart = z.infer<
  typeof accountConnectionStartSchema
>;
export type AccountConnectionResponse = z.infer<
  typeof accountConnectionResponseSchema
>;
export type GetAccountResponse = z.infer<typeof getAccountResponseSchema>;
export type DisconnectAccountResponse = z.infer<
  typeof disconnectAccountResponseSchema
>;
export type Profile = z.infer<typeof profileSchema>;
export type ProfileResponse = z.infer<typeof profileResponseSchema>;
export type ProfileListResponse = z.infer<typeof profileListResponseSchema>;
export type ProfileDeleteResponse = z.infer<typeof profileDeleteResponseSchema>;
export type AnalyticsMetric = z.infer<typeof analyticsMetricSchema>;
export type AnalyticsMetricDefinition = z.infer<
  typeof analyticsMetricDefinitionSchema
>;
export type AnalyticsCapabilities = z.infer<typeof analyticsCapabilitiesSchema>;
export type AnalyticsAccount = z.infer<typeof analyticsAccountSchema>;
export type AnalyticsRange = z.infer<typeof analyticsRangeSchema>;
export type AnalyticsComparison = z.infer<typeof analyticsComparisonSchema>;
export type AccountAnalyticsPost = z.infer<typeof accountAnalyticsPostSchema>;
export type PostAnalyticsTarget = z.infer<typeof postAnalyticsTargetSchema>;
export type AccountAnalyticsResponse = z.infer<
  typeof accountAnalyticsResponseSchema
>;
export type AccountAnalyticsPostsResponse = z.infer<
  typeof accountAnalyticsPostsResponseSchema
>;
export type PostAnalyticsResponse = z.infer<typeof postAnalyticsResponseSchema>;
export type PlatformCapability = z.infer<typeof platformCapabilitySchema>;
export type PlatformDestination = z.infer<typeof platformDestinationSchema>;
export type TikTokCreatorInfo = z.infer<typeof tiktokCreatorInfoSchema>;
export type GetAccountPublishingOptionsResponse = z.infer<
  typeof getAccountPublishingOptionsResponseSchema
>;
export type PublishingOptionsResponse = z.infer<
  typeof publishingOptionsResponseSchema
>;
export type ReelAudioSearch = z.infer<typeof reelAudioSearchSchema>;
export type ReelAudioOption = z.infer<typeof reelAudioOptionSchema>;
export type PublishingOptionsSearches = { reelAudioSearch?: ReelAudioSearch };
export type PublishingSchemaResponse = z.infer<
  typeof publishingSchemaResponseSchema
>;
export type CreditBillingResponse = z.infer<typeof creditBillingResponseSchema>;
export type XApiPricingResponse = z.infer<typeof xApiPricingResponseSchema>;
export type UsageForecastLimit = z.infer<typeof usageForecastLimitSchema>;
export type UsageForecastResponse = z.infer<typeof usageForecastResponseSchema>;
export type PublishingLimitsRequest = z.infer<
  typeof publishingLimitsRequestSchema
>;
export type PublishingLimitsResponse = z.infer<
  typeof publishingLimitsResponseSchema
>;
export type WebhookEventType = z.infer<typeof webhookEventTypeSchema>;
export type WebhookEventEnvelope = z.infer<typeof webhookEventEnvelopeSchema>;
export type PostResponseTarget = z.infer<typeof postResponseTargetSchema>;
export type ListAccountsResponse = z.infer<typeof listAccountsResponseSchema>;
export type ListPostsResponse = z.infer<typeof listPostsResponseSchema>;
export type GetPostResponse = z.infer<typeof getPostResponseSchema>;
export type CreatePostResponse = z.infer<typeof createPostResponseSchema>;
export type UpdatePostResponse = z.infer<typeof updatePostResponseSchema>;
export type RetryPostResponse = z.infer<typeof retryPostResponseSchema>;
export type DeletePostResponse = z.infer<typeof deletePostResponseSchema>;
export type FirstCommentActionResponse = z.infer<
  typeof firstCommentActionResponseSchema
>;
export type PublishedDeletionReason = z.infer<
  typeof publishedDeletionReasonSchema
>;
export type DeletePublishedPostResponse = z.infer<
  typeof deletePublishedPostResponseSchema
>;
export type CancelPostResponse = z.infer<typeof cancelPostResponseSchema>;
export type CreateMediaUploadResponse = z.infer<
  typeof createMediaUploadResponseSchema
>;
export type ConfirmMediaUploadResponse = z.infer<
  typeof confirmMediaUploadResponseSchema
>;
export type UploadMediaFromUrlResponse = z.infer<
  typeof uploadMediaFromUrlResponseSchema
>;

export type CreatePostInput = z.input<typeof createPostInputSchema>;
export type ConnectAccountInput = {
  redirectUrl?: string;
  /** Bluesky handle or authorization server; required for Mastodon as the server or `you@server`. */
  handle?: string;
  /**
   * Instagram only. `instagram_login` (default) connects one professional account directly;
   * `facebook_login` signs in with Facebook and connects every eligible Instagram professional
   * account linked to the Pages the user manages. Reconnects keep the account's existing method.
   */
  connectionMethod?: InstagramConnectionMethod;
  credentials?: z.input<typeof wircleAccountCredentialsSchema>;
};
export type ReconnectAccountInput = z.input<typeof accountReconnectInputSchema>;
export type CreateProfileInput = z.input<typeof createProfileInputSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileInputSchema>;
export type UpdatePostInput = z.input<typeof updatePostInputSchema>;
export type RetryPostInput = z.input<typeof retryPostInputSchema>;
export type ListPostsInput = z.input<typeof listPostsInputSchema>;
export type AccountAnalyticsInput = z.input<typeof accountAnalyticsInputSchema>;
export type AccountAnalyticsPostsInput = z.input<
  typeof accountAnalyticsPostsInputSchema
>;
export type PostAnalyticsInput = z.input<typeof postAnalyticsInputSchema>;
export type CreateMediaUploadInput = z.input<
  typeof createMediaUploadInputSchema
>;
export type UploadMediaFromUrlInput = z.input<
  typeof uploadMediaFromUrlInputSchema
>;

export type ApiValidationIssue = {
  path: string;
  code: string;
  message: string;
};

export type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    /** Extra facts some codes carry, such as `windowExpiredAt` on `MESSAGING_WINDOW_CLOSED`. */
    details?: Record<string, unknown>;
    issues?: ApiValidationIssue[];
  };
};

// ─── Comment automations ─────────────────────────────────────────────────────

/** Rule fields a comment automation accepts: the Instagram `instagramCommentHook*` settings. */
export const COMMENT_AUTOMATION_SETTINGS_KEYS = [
  "instagramCommentHookMatchMode",
  "instagramCommentHookKeywords",
  "instagramCommentHookExcludeKeywords",
  "instagramCommentHookMatchType",
  "instagramCommentHookReplyMessage",
  "instagramCommentHookDmEnabled",
  "instagramCommentHookPublicReplyEnabled",
  "instagramCommentHookPublicReplyMessage",
  "instagramCommentHookDeliveryMode",
  "instagramCommentHookOpeningMessage",
  "instagramCommentHookOpeningButtonLabel",
  "instagramCommentHookFollowGateEnabled",
  "instagramCommentHookFollowGateMode",
  "instagramCommentHookNotFollowingMessage",
  "instagramCommentHookRetryButtonLabel",
  "instagramCommentHookLinkUrl",
  "instagramCommentHookLinkButtonLabel",
] as const;
export type CommentAutomationSettingsKey =
  (typeof COMMENT_AUTOMATION_SETTINGS_KEYS)[number];

/** Static comment automation support per platform, from the generated contract. */
export function getCommentAutomationCapability(
  platform: Platform,
): z.infer<typeof commentAutomationCapabilitySchema> {
  const capability = PUBLIC_PUBLISHING_CONTRACT.platforms[platform]
    .capability as {
    commentAutomation?: { available: boolean; reply: readonly string[] };
  };
  return {
    available: capability.commentAutomation?.available ?? false,
    reply: [...(capability.commentAutomation?.reply ?? [])],
  };
}

/**
 * Optional texts, button labels and the link. On a comment automation `null` or a blank string
 * clears them: no link, or back to the default text. On update, a key left out keeps its value.
 */
export const COMMENT_AUTOMATION_CLEARABLE_SETTINGS_KEYS = [
  "instagramCommentHookPublicReplyMessage",
  "instagramCommentHookOpeningMessage",
  "instagramCommentHookOpeningButtonLabel",
  "instagramCommentHookNotFollowingMessage",
  "instagramCommentHookRetryButtonLabel",
  "instagramCommentHookLinkUrl",
  "instagramCommentHookLinkButtonLabel",
] as const;
type CommentAutomationClearableSettingsKey =
  (typeof COMMENT_AUTOMATION_CLEARABLE_SETTINGS_KEYS)[number];

export type CommentAutomationSettingsInput = Omit<
  Pick<InstagramSettings, CommentAutomationSettingsKey>,
  CommentAutomationClearableSettingsKey
> & {
  [K in CommentAutomationClearableSettingsKey]?: InstagramSettings[K] | null;
};

const commentAutomationClearableKeys: ReadonlySet<string> = new Set(
  COMMENT_AUTOMATION_CLEARABLE_SETTINGS_KEYS,
);

/** The generated field schema, also taking `null`; a blank string becomes `null`. */
function clearableSetting(schema: z.ZodTypeAny): z.ZodTypeAny {
  return z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    schema.nullable(),
  );
}

const instagramContractFields = PUBLIC_PUBLISHING_CONTRACT.platforms.instagram
  .capability.fields as Record<string, GeneratedField>;

/** Built from the generated Instagram field limits; never hand-written. */
export const commentAutomationSettingsInputSchema = z
  .object(
    Object.fromEntries(
      COMMENT_AUTOMATION_SETTINGS_KEYS.map((key) => {
        const config = instagramContractFields[key];
        if (!config) throw new Error(`Generated contract is missing ${key}`);
        const schema = buildGeneratedFieldSchema(key, config);
        return [
          key,
          commentAutomationClearableKeys.has(key)
            ? clearableSetting(schema)
            : schema,
        ];
      }),
    ),
  )
  .strict() as unknown as z.ZodType<CommentAutomationSettingsInput>;

export const commentAutomationStatusSchema = z.enum([
  "on",
  "paused",
  "needs_attention",
  "waiting",
]);

/**
 * `post`: one Instagram post (the default). `account`: every post of the account, old and new,
 * keywords only.
 */
export const commentAutomationScopeSchema = z.enum(["post", "account"]);

/** Most posts an automation on all posts can leave out. */
export const COMMENT_AUTOMATION_MAX_EXCLUDED_POSTS = 50;

const commentAutomationCursorSchema = z.string().min(1).max(512);
const commentAutomationLimitSchema = z.number().int().min(1).max(100);
const commentAutomationExcludedPostIdsSchema = z
  .array(z.string().trim().min(1))
  .max(COMMENT_AUTOMATION_MAX_EXCLUDED_POSTS);

export const listCommentAutomationsInputSchema = z
  .object({
    accountId: z.string().min(1).optional(),
    enabled: z.boolean().optional(),
    status: commentAutomationStatusSchema.optional(),
    scope: commentAutomationScopeSchema.optional(),
    cursor: commentAutomationCursorSchema.optional(),
    limit: commentAutomationLimitSchema.optional(),
  })
  .strict();

export const createCommentAutomationInputSchema = z
  .object({
    accountId: z.string().min(1),
    /**
     * `post` (default): the post in `platformPostId`. `account`: every post of the account,
     * keywords only; leave out `platformPostId`.
     */
    scope: commentAutomationScopeSchema.optional(),
    /** The id Instagram assigned to the post. Required unless `scope` is `account`. */
    platformPostId: z.string().trim().min(1).optional(),
    /** `scope: "account"` only: Instagram post ids to leave out, up to 50. */
    excludedPostIds: commentAutomationExcludedPostIdsSchema.optional(),
    settings: commentAutomationSettingsInputSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const scope = value.scope ?? "post";
    if (scope === "post" && !value.platformPostId) {
      ctx.addIssue({
        code: "custom",
        path: ["platformPostId"],
        message: "platformPostId is required unless scope is account.",
      });
    }
    if (scope === "account" && value.platformPostId) {
      ctx.addIssue({
        code: "custom",
        path: ["platformPostId"],
        message: "Leave out platformPostId when scope is account.",
      });
    }
    if (scope === "post" && value.excludedPostIds !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["excludedPostIds"],
        message: "excludedPostIds is only for scope account.",
      });
    }
  });

export const updateCommentAutomationInputSchema = z
  .object({
    settings: commentAutomationSettingsInputSchema.optional(),
    /** `false` pauses; `true` turns it back on. */
    enabled: z.boolean().optional(),
    /** Automations on all posts only: replaces the posts left out. */
    excludedPostIds: commentAutomationExcludedPostIdsSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.settings !== undefined ||
      value.enabled !== undefined ||
      value.excludedPostIds !== undefined,
    { message: "Send settings, enabled, excludedPostIds, or a combination." },
  );

export const listCommentAutomationDeliveriesInputSchema = z
  .object({
    cursor: commentAutomationCursorSchema.optional(),
    limit: commentAutomationLimitSchema.optional(),
  })
  .strict();

export const commentAutomationSettingsSchema = z.object({
  instagramCommentHookMatchMode: z.string(),
  instagramCommentHookKeywords: z.array(z.string()),
  instagramCommentHookExcludeKeywords: z.array(z.string()),
  instagramCommentHookMatchType: z.string(),
  instagramCommentHookReplyMessage: z.string(),
  instagramCommentHookDmEnabled: z.boolean(),
  instagramCommentHookPublicReplyEnabled: z.boolean(),
  instagramCommentHookPublicReplyMessage: z.string().nullable(),
  /**
   * `direct` sends the DM right away. `tap_to_unlock` sends an opening message with a button
   * first, and the DM after the person taps. Older APIs leave these fields out; they parse as
   * `direct` with no follower check.
   */
  instagramCommentHookDeliveryMode: z.string().default("direct"),
  /** Texts and button labels: null means the default text is sent. */
  instagramCommentHookOpeningMessage: z.string().nullable().default(null),
  instagramCommentHookOpeningButtonLabel: z.string().nullable().default(null),
  /** Send the DM only to people who follow the account. */
  instagramCommentHookFollowGateEnabled: z.boolean().default(false),
  /** `lenient` sends anyway when Instagram cannot confirm; `strict` only after it confirms. */
  instagramCommentHookFollowGateMode: z.string().default("lenient"),
  instagramCommentHookNotFollowingMessage: z.string().nullable().default(null),
  instagramCommentHookRetryButtonLabel: z.string().nullable().default(null),
  instagramCommentHookLinkUrl: z.string().nullable().default(null),
  instagramCommentHookLinkButtonLabel: z.string().nullable().default(null),
});

export const commentAutomationExcludedPostSchema = z.object({
  platformPostId: z.string(),
  url: z.string().nullable(),
  caption: z.string().nullable(),
  mediaType: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
});

export const commentAutomationSchema = z.object({
  id: z.string(),
  platform: platformSchema,
  /** `post`: one Instagram post. `account`: every post of the account (`post` fields are null). */
  scope: commentAutomationScopeSchema.default("post"),
  /** Posts left out of an automation on all posts. Always empty for `post`. */
  excludedPosts: z.array(commentAutomationExcludedPostSchema).default([]),
  /** `on`, `paused` (by you), `needs_attention` (paused by post2all, see `pausedReason`), or `waiting` (post not published yet). */
  status: commentAutomationStatusSchema,
  enabled: z.boolean(),
  pausedReason: z.string().nullable(),
  source: z.string(),
  account: z.object({
    id: z.string().nullable(),
    username: z.string().nullable(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    status: z.string().nullable(),
  }),
  post: z.object({
    platformPostId: z.string().nullable(),
    url: z.string().nullable(),
    origin: z.enum(["post2all", "instagram"]),
    publishedAt: z.string().nullable(),
    caption: z.string().nullable(),
    mediaType: z.string().nullable(),
    thumbnailUrl: z.string().nullable(),
    postId: z.string().nullable(),
    postAccountId: z.string().nullable(),
  }),
  settings: commentAutomationSettingsSchema,
  stats: z.object({
    sent7d: z.number(),
    failed7d: z.number(),
    skipped7d: z.number(),
    /** `tap_to_unlock`: people who tapped the button or replied in the last 7 days. */
    tapped7d: z.number().default(0),
    /** `tap_to_unlock`: DMs sent after a tap in the last 7 days. */
    unlocked7d: z.number().default(0),
    followGatePassed7d: z.number().default(0),
    /** People still not following after a check. */
    followGateFailed7d: z.number().default(0),
    lastDeliveryAt: z.string().nullable(),
  }),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** What happened after the opening message of a `tap_to_unlock` automation. */
export const commentAutomationUnlockSchema = z.object({
  /** `awaiting_tap`, `awaiting_follow`, `completed`, or `expired`. */
  state: z.string(),
  tapped: z.boolean(),
  linkSent: z.boolean(),
  /** `passed`, `failed`, `unverified`, or null when no follower check ran. */
  followGateResult: z.string().nullable(),
  error: z.string().nullable(),
});

export const commentAutomationDeliverySchema = z.object({
  id: z.string(),
  commentId: z.string(),
  /** The Instagram post the comment was on, when known. */
  platformPostId: z.string().nullable().default(null),
  commenterUsername: z.string().nullable(),
  commentText: z.string(),
  status: z.enum(["queued", "processing", "sent", "failed", "skipped"]),
  error: z.string().nullable(),
  dmSent: z.boolean(),
  publicReplySent: z.boolean(),
  publicReplyError: z.string().nullable(),
  /** Null for `direct` automations and on older APIs. */
  unlock: commentAutomationUnlockSchema.nullable().default(null),
  createdAt: z.string(),
});

const commentAutomationPaginationSchema = z.object({
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const listCommentAutomationsResponseSchema = z.object({
  automations: z.array(commentAutomationSchema),
  pagination: commentAutomationPaginationSchema,
});
export const getCommentAutomationResponseSchema = z.object({
  automation: commentAutomationSchema,
});
export const updateCommentAutomationResponseSchema = z.object({
  automation: commentAutomationSchema,
  warnings: z.array(z.string()),
});
export const createCommentAutomationResponseSchema =
  updateCommentAutomationResponseSchema.extend({ created: z.boolean() });
export const deleteCommentAutomationResponseSchema = z.object({
  success: z.literal(true),
});
export const listCommentAutomationDeliveriesResponseSchema = z.object({
  deliveries: z.array(commentAutomationDeliverySchema),
  pagination: commentAutomationPaginationSchema,
});

export type CommentAutomationStatus = z.infer<
  typeof commentAutomationStatusSchema
>;
export type CommentAutomationScope = z.infer<
  typeof commentAutomationScopeSchema
>;
export type CommentAutomationExcludedPost = z.infer<
  typeof commentAutomationExcludedPostSchema
>;
export type CommentAutomation = z.infer<typeof commentAutomationSchema>;
export type CommentAutomationUnlock = z.infer<
  typeof commentAutomationUnlockSchema
>;
export type CommentAutomationDelivery = z.infer<
  typeof commentAutomationDeliverySchema
>;
export type ListCommentAutomationsInput = z.input<
  typeof listCommentAutomationsInputSchema
>;
export type CreateCommentAutomationInput = z.input<
  typeof createCommentAutomationInputSchema
>;
export type UpdateCommentAutomationInput = z.input<
  typeof updateCommentAutomationInputSchema
>;
export type ListCommentAutomationDeliveriesInput = z.input<
  typeof listCommentAutomationDeliveriesInputSchema
>;
export type ListCommentAutomationsResponse = z.infer<
  typeof listCommentAutomationsResponseSchema
>;
export type GetCommentAutomationResponse = z.infer<
  typeof getCommentAutomationResponseSchema
>;
export type CreateCommentAutomationResponse = z.infer<
  typeof createCommentAutomationResponseSchema
>;
export type UpdateCommentAutomationResponse = z.infer<
  typeof updateCommentAutomationResponseSchema
>;
export type DeleteCommentAutomationResponse = z.infer<
  typeof deleteCommentAutomationResponseSchema
>;
export type ListCommentAutomationDeliveriesResponse = z.infer<
  typeof listCommentAutomationDeliveriesResponseSchema
>;

// ─── Inbox (DMs) and Engagement (comments) ───────────────────────────────────

/** Platforms with DMs in the Inbox. */
export const INBOX_PLATFORMS = ["instagram", "bluesky"] as const;
/** Platforms with comments in Engagement. Threads comments are not available. */
export const ENGAGEMENT_PLATFORMS = [
  "instagram",
  "facebook",
  "bluesky",
] as const;

/** Error codes the conversation endpoints can return, besides the general API codes. */
export const INBOX_ERROR_CODES = [
  "INVALID_REQUEST",
  "CONVERSATION_NOT_FOUND",
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_NOT_ELIGIBLE",
  "ACCOUNT_RECONNECT_REQUIRED",
  "MESSAGING_WINDOW_CLOSED",
  "RATE_LIMITED",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "PROVIDER_ERROR",
] as const;
export type InboxErrorCode = (typeof INBOX_ERROR_CODES)[number];

/** Error codes the comment endpoints can return, besides the general API codes. */
export const ENGAGEMENT_ERROR_CODES = [
  "INVALID_REQUEST",
  "COMMENT_NOT_FOUND",
  "ACCOUNT_NOT_FOUND",
  "ACCOUNT_NOT_ELIGIBLE",
  "ACCOUNT_DISCONNECTED",
  "ACCOUNT_RECONNECT_REQUIRED",
  "ACTION_NOT_SUPPORTED",
  "RATE_LIMITED",
  "IDEMPOTENCY_CONFLICT",
  "IDEMPOTENCY_IN_PROGRESS",
  "PROVIDER_ERROR",
] as const;
export type EngagementErrorCode = (typeof ENGAGEMENT_ERROR_CODES)[number];

export const INBOX_MESSAGE_TEXT_MAX_LENGTH = 1000;
export const INBOX_MESSAGE_MAX_BUTTONS = 3;
export const INBOX_MESSAGE_MAX_QUICK_REPLIES = 13;
export const INBOX_MESSAGE_BUTTON_TITLE_MAX_LENGTH = 20;
/** Hard ceiling for a comment reply; each platform has its own smaller limit. */
export const ENGAGEMENT_REPLY_MAX_LENGTH = 8000;
/** Most ids one post-wide handled call accepts or returns. */
export const ENGAGEMENT_POST_HANDLED_MAX_IDS = 10_000;

const inboxIdSchema = z.string().trim().min(1);
const inboxCursorSchema = z.string().min(1).max(512);
const inboxLimitSchema = z.number().int().min(1).max(100);

/** A value from a known list, or one a newer API added. */
function openEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z.union([z.enum(values), z.string()]);
}

export const inboxPlatformSchema = z.enum(INBOX_PLATFORMS);
export const engagementPlatformSchema = z.enum(ENGAGEMENT_PLATFORMS);
export const inboxConversationStatusSchema = z.enum(["active", "archived"]);

// Requests

export const listInboxConversationsInputSchema = z
  .object({
    profileId: inboxIdSchema.optional(),
    accountId: inboxIdSchema.optional(),
    platform: inboxPlatformSchema.optional(),
    /** Default `active`. */
    status: z.enum(["active", "archived", "all"]).optional(),
    /** `needs_reply`: the person wrote last. `automated`: only a comment automation talked there. */
    view: z.enum(["needs_reply", "unread", "all", "automated"]).optional(),
    unread: z.boolean().optional(),
    cursor: inboxCursorSchema.optional(),
    limit: inboxLimitSchema.optional(),
  })
  .strict();

export const updateInboxConversationInputSchema = z
  .object({ status: inboxConversationStatusSchema })
  .strict();

export const listInboxMessagesInputSchema = z
  .object({
    cursor: inboxCursorSchema.optional(),
    limit: inboxLimitSchema.optional(),
  })
  .strict();

const inboxButtonTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(INBOX_MESSAGE_BUTTON_TITLE_MAX_LENGTH);
const inboxPayloadSchema = z.string().trim().min(1).max(1000);

export const inboxMessageButtonSchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("url"),
      title: inboxButtonTitleSchema,
      url: z
        .string()
        .url()
        .max(2048)
        .refine(
          (value) => value.startsWith("https://"),
          "Button URLs must use HTTPS",
        ),
    })
    .strict(),
  z
    .object({
      type: z.literal("postback"),
      title: inboxButtonTitleSchema,
      payload: inboxPayloadSchema,
    })
    .strict(),
]);

export const inboxQuickReplySchema = z
  .object({ title: inboxButtonTitleSchema, payload: inboxPayloadSchema })
  .strict();

/**
 * A DM in an existing conversation. Buttons and quick replies are Instagram only and cannot
 * be combined. The API checks the platform's own text limit.
 */
export const sendInboxMessageInputSchema = z
  .object({
    message: z.string().trim().min(1).max(INBOX_MESSAGE_TEXT_MAX_LENGTH),
    buttons: z
      .array(inboxMessageButtonSchema)
      .min(1)
      .max(INBOX_MESSAGE_MAX_BUTTONS)
      .optional(),
    quickReplies: z
      .array(inboxQuickReplySchema)
      .min(1)
      .max(INBOX_MESSAGE_MAX_QUICK_REPLIES)
      .optional(),
  })
  .strict()
  .refine((value) => !(value.buttons && value.quickReplies), {
    message: "Send buttons or quickReplies, not both.",
  });

export const inboxUnreadCountInputSchema = z
  .object({
    profileId: inboxIdSchema.optional(),
    accountId: inboxIdSchema.optional(),
  })
  .strict();

const inboxCommentFilterShape = {
  profileId: inboxIdSchema.optional(),
  accountId: inboxIdSchema.optional(),
  platform: engagementPlatformSchema.optional(),
};

export const listInboxCommentsInputSchema = z
  .object({
    ...inboxCommentFilterShape,
    /** Default `pending`. */
    status: z.enum(["pending", "handled", "all"]).optional(),
    /** The platform's post id (`platformPostId` from `listInboxCommentPosts`). */
    postId: inboxIdSchema.optional(),
    /** Also return the account's own comments and replies. */
    includeOwn: z.boolean().optional(),
    /** `true`: only comments hidden on the platform. `false`: only visible ones. */
    hidden: z.boolean().optional(),
    cursor: inboxCursorSchema.optional(),
    limit: inboxLimitSchema.optional(),
  })
  .strict();

export const listInboxCommentPostsInputSchema = z
  .object({
    ...inboxCommentFilterShape,
    /** Keeps posts with at least one comment of that status. Default `all`. */
    status: z.enum(["pending", "handled", "all"]).optional(),
    hidden: z.boolean().optional(),
    cursor: inboxCursorSchema.optional(),
    limit: inboxLimitSchema.optional(),
  })
  .strict();

export const inboxCommentSummaryInputSchema = z
  .object(inboxCommentFilterShape)
  .strict();

export const replyToInboxCommentInputSchema = z
  .object({
    message: z.string().trim().min(1).max(ENGAGEMENT_REPLY_MAX_LENGTH),
  })
  .strict();

/**
 * `handled: true` marks every pending comment on the post handled. `handled: false` puts the
 * given `ids` back to pending (the ids the first call returned).
 */
export const setInboxPostCommentsHandledInputSchema = z
  .object({
    ...inboxCommentFilterShape,
    /** The platform's post id (`platformPostId` from `listInboxCommentPosts`). */
    postId: inboxIdSchema,
    handled: z.boolean(),
    ids: z
      .array(inboxIdSchema)
      .min(1)
      .max(ENGAGEMENT_POST_HANDLED_MAX_IDS)
      .optional(),
  })
  .strict()
  .refine((value) => value.handled || value.ids !== undefined, {
    message: "Pass the ids to put back to pending.",
    path: ["ids"],
  });

// Responses

const inboxPaginationSchema = z.object({
  hasMore: z.boolean(),
  nextCursor: z.string().nullable(),
});

export const inboxFailedAccountSchema = z.object({
  accountId: z.string(),
  code: z.string(),
  error: z.string(),
});

export const inboxConversationSchema = z.object({
  id: z.string(),
  platform: openEnum(INBOX_PLATFORMS),
  accountId: z.string(),
  account: z.object({
    id: z.string(),
    username: z.string().nullable(),
    displayName: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    status: z.string(),
  }),
  participant: z.object({
    /** The platform's id for the person. */
    id: z.string(),
    username: z.string().nullable(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    /** Null until the platform reveals it. */
    followsBusiness: z.boolean().nullable(),
  }),
  status: openEnum(["active", "archived"]),
  unreadCount: z.number(),
  /** The person wrote after the account's last message. */
  needsReply: z.boolean(),
  /** Only a comment automation talked here. */
  automationOnly: z.boolean(),
  lastMessage: z
    .object({
      text: z.string().nullable(),
      direction: openEnum(["inbound", "outbound"]),
      createdAt: z.string(),
    })
    .nullable(),
  /** Instagram allows replies for 24 hours after the person's last message. */
  messagingWindow: z.object({
    open: z.boolean(),
    expiresAt: z.string().nullable(),
  }),
  canReply: z.boolean(),
  canArchive: z.boolean(),
  canMarkRead: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const inboxMessageAttachmentSchema = z.object({
  type: z.string(),
  mimeType: z.string().nullable(),
  /** Best URL to show. Stored copies are signed and expire after about an hour. */
  url: z.string().nullable(),
  storedMediaUrl: z.string().nullable(),
  /** The platform's own URL. It expires. */
  platformUrl: z.string().nullable(),
  unavailableReason: z.string().nullable(),
});

export const inboxMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  accountId: z.string(),
  platformMessageId: z.string().nullable(),
  direction: openEnum(["inbound", "outbound"]),
  /** `native_echo`: sent from the platform's own app. `automation`: sent by a comment automation. */
  source: openEnum([
    "webhook",
    "sync",
    "app_send",
    "native_echo",
    "automation",
  ]),
  status: openEnum([
    "pending",
    "sent",
    "delivered",
    "read",
    "failed",
    "received",
  ]),
  text: z.string().nullable(),
  attachments: z.array(inboxMessageAttachmentSchema),
  replyToPlatformMessageId: z.string().nullable(),
  story: z
    .object({
      kind: openEnum(["reply", "mention"]),
      storyId: z.string().nullable(),
      url: z.string().nullable(),
    })
    .nullable(),
  quickReplyPayload: z.string().nullable(),
  postbackPayload: z.string().nullable(),
  reactions: z.array(
    z.object({
      by: openEnum(["participant", "business"]),
      reaction: z.string().nullable(),
      emoji: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  failureReason: z.string().nullable(),
  isUnsupported: z.boolean(),
  editedAt: z.string().nullable(),
  deletedAt: z.string().nullable(),
  createdAt: z.string(),
});

export const listInboxConversationsResponseSchema = z.object({
  data: z.array(inboxConversationSchema),
  pagination: inboxPaginationSchema,
  /** Accounts whose conversations could not be read. */
  meta: z.object({ failedAccounts: z.array(inboxFailedAccountSchema) }),
});
export const inboxConversationResponseSchema = z.object({
  data: inboxConversationSchema,
});
export const listInboxMessagesResponseSchema = z.object({
  data: z.array(inboxMessageSchema),
  pagination: inboxPaginationSchema,
});
export const inboxMessageResponseSchema = z.object({
  data: inboxMessageSchema,
});
export const inboxUnreadCountResponseSchema = z.object({
  data: z.object({
    unreadConversations: z.number(),
    unreadMessages: z.number(),
    /** Active conversations waiting for a reply. */
    needsReplyConversations: z.number(),
    accounts: z.array(
      z.object({
        accountId: z.string(),
        unreadConversations: z.number(),
        unreadMessages: z.number(),
        needsReplyConversations: z.number(),
      }),
    ),
  }),
});
export const inboxConversationSyncResponseSchema = z.object({
  data: z.object({
    accountId: z.string(),
    status: openEnum(["queued"]),
    /** The next sync for this account is refused before this time. */
    nextAllowedAt: z.string(),
  }),
});

export const inboxCommentSchema = z.object({
  id: z.string(),
  platform: openEnum(["instagram", "facebook", "threads", "bluesky"]),
  kind: openEnum(["comment", "mention"]),
  accountId: z.string(),
  /** The platform's comment id. */
  platformCommentId: z.string(),
  /** Platform id of the comment this one replies to. Null for top-level comments. */
  parentPlatformCommentId: z.string().nullable(),
  author: z.object({
    platformId: z.string().nullable(),
    username: z.string().nullable(),
    name: z.string().nullable(),
    avatarUrl: z.string().nullable(),
  }),
  text: z.string(),
  likeCount: z.number().nullable(),
  /** Null when the platform does not report it. */
  isHidden: z.boolean().nullable(),
  /** Written by the connected account itself. */
  isOwn: z.boolean(),
  /** `pending` until marked handled, hidden on the platform, or answered by a comment automation. */
  status: openEnum(["pending", "handled"]),
  handledAt: z.string().nullable(),
  post: z.object({
    platformPostId: z.string().nullable(),
    caption: z.string().nullable(),
    url: z.string().nullable(),
    thumbnailUrl: z.string().nullable(),
  }),
  /** What the platform allows on this comment. Check before reply, hide or delete. */
  capabilities: z.object({
    canReply: z.boolean(),
    canHide: z.boolean(),
    canDelete: z.boolean(),
  }),
  createdAt: z.string(),
});

export const inboxCommentPostSchema = z.object({
  accountId: z.string(),
  platform: openEnum(["instagram", "facebook", "threads", "bluesky"]),
  platformPostId: z.string(),
  caption: z.string().nullable(),
  url: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  /** Comments stored by post2all, not the platform's lifetime total. */
  commentCount: z.number(),
  pendingCount: z.number(),
  lastCommentAt: z.string().nullable(),
});

export const listInboxCommentsResponseSchema = z.object({
  data: z.array(inboxCommentSchema),
  pagination: inboxPaginationSchema,
  /** Accounts whose last comment sync failed. */
  meta: z.object({ failedAccounts: z.array(inboxFailedAccountSchema) }),
});
export const listInboxCommentPostsResponseSchema = z.object({
  data: z.array(inboxCommentPostSchema),
  pagination: inboxPaginationSchema,
  meta: z.object({ failedAccounts: z.array(inboxFailedAccountSchema) }),
});
export const inboxCommentSummaryResponseSchema = z.object({
  data: z.object({
    totalPending: z.number(),
    accounts: z.array(
      z.object({
        accountId: z.string(),
        platform: z.string(),
        username: z.string().nullable(),
        pending: z.number(),
        lastSyncedAt: z.string().nullable(),
        syncError: z.object({ code: z.string(), error: z.string() }).nullable(),
      }),
    ),
  }),
});
export const inboxCommentResponseSchema = z.object({
  data: inboxCommentSchema,
});
export const replyToInboxCommentResponseSchema = z.object({
  data: z.object({ comment: inboxCommentSchema, reply: inboxCommentSchema }),
});
export const setInboxPostCommentsHandledResponseSchema = z.object({
  data: z.object({ ids: z.array(z.string()), count: z.number() }),
});
export const deleteInboxCommentResponseSchema = z.object({
  success: z.literal(true),
});
export const inboxCommentSyncResponseSchema = z.object({
  data: z.object({
    accountId: z.string(),
    postsChecked: z.number(),
    commentsSeen: z.number(),
    newComments: z.number(),
    syncedAt: z.string(),
  }),
});

// Webhook event data

/** `data` of `message.received` (inbound) and `message.sent` (outbound) webhook events. */
export const messageWebhookDataSchema = z.object({
  messageId: z.string(),
  conversationId: z.string(),
  accountId: z.string(),
  platform: openEnum(INBOX_PLATFORMS),
  platformMessageId: z.string().nullable(),
  direction: openEnum(["inbound", "outbound"]),
  source: openEnum([
    "webhook",
    "sync",
    "app_send",
    "native_echo",
    "automation",
  ]),
  participant: z.object({
    id: z.string(),
    username: z.string().nullable(),
    name: z.string().nullable(),
  }),
  text: z.string().nullable(),
  /** `url` is the platform's own URL. It expires. */
  attachments: z.array(
    z.object({ type: z.string(), url: z.string().nullable() }),
  ),
  postbackPayload: z.string().nullable(),
  quickReplyPayload: z.string().nullable(),
  createdAt: z.string(),
});

/** `data` of the `comment.received` webhook event. */
export const commentReceivedWebhookDataSchema = z.object({
  comment: inboxCommentSchema,
});

export type InboxPlatform = z.infer<typeof inboxPlatformSchema>;
export type EngagementPlatform = z.infer<typeof engagementPlatformSchema>;
export type InboxConversation = z.infer<typeof inboxConversationSchema>;
export type InboxMessage = z.infer<typeof inboxMessageSchema>;
export type InboxMessageAttachment = z.infer<
  typeof inboxMessageAttachmentSchema
>;
export type InboxMessageButton = z.infer<typeof inboxMessageButtonSchema>;
export type InboxQuickReply = z.infer<typeof inboxQuickReplySchema>;
export type InboxFailedAccount = z.infer<typeof inboxFailedAccountSchema>;
export type InboxComment = z.infer<typeof inboxCommentSchema>;
export type InboxCommentPost = z.infer<typeof inboxCommentPostSchema>;
export type ListInboxConversationsInput = z.input<
  typeof listInboxConversationsInputSchema
>;
export type UpdateInboxConversationInput = z.input<
  typeof updateInboxConversationInputSchema
>;
export type ListInboxMessagesInput = z.input<
  typeof listInboxMessagesInputSchema
>;
export type SendInboxMessageInput = z.input<typeof sendInboxMessageInputSchema>;
export type InboxUnreadCountInput = z.input<typeof inboxUnreadCountInputSchema>;
export type ListInboxCommentsInput = z.input<
  typeof listInboxCommentsInputSchema
>;
export type ListInboxCommentPostsInput = z.input<
  typeof listInboxCommentPostsInputSchema
>;
export type InboxCommentSummaryInput = z.input<
  typeof inboxCommentSummaryInputSchema
>;
export type ReplyToInboxCommentInput = z.input<
  typeof replyToInboxCommentInputSchema
>;
export type SetInboxPostCommentsHandledInput = z.input<
  typeof setInboxPostCommentsHandledInputSchema
>;
export type ListInboxConversationsResponse = z.infer<
  typeof listInboxConversationsResponseSchema
>;
export type InboxConversationResponse = z.infer<
  typeof inboxConversationResponseSchema
>;
export type ListInboxMessagesResponse = z.infer<
  typeof listInboxMessagesResponseSchema
>;
export type InboxMessageResponse = z.infer<typeof inboxMessageResponseSchema>;
export type InboxUnreadCountResponse = z.infer<
  typeof inboxUnreadCountResponseSchema
>;
export type InboxConversationSyncResponse = z.infer<
  typeof inboxConversationSyncResponseSchema
>;
export type ListInboxCommentsResponse = z.infer<
  typeof listInboxCommentsResponseSchema
>;
export type ListInboxCommentPostsResponse = z.infer<
  typeof listInboxCommentPostsResponseSchema
>;
export type InboxCommentSummaryResponse = z.infer<
  typeof inboxCommentSummaryResponseSchema
>;
export type InboxCommentResponse = z.infer<typeof inboxCommentResponseSchema>;
export type ReplyToInboxCommentResponse = z.infer<
  typeof replyToInboxCommentResponseSchema
>;
export type SetInboxPostCommentsHandledResponse = z.infer<
  typeof setInboxPostCommentsHandledResponseSchema
>;
export type DeleteInboxCommentResponse = z.infer<
  typeof deleteInboxCommentResponseSchema
>;
export type InboxCommentSyncResponse = z.infer<
  typeof inboxCommentSyncResponseSchema
>;
export type MessageWebhookData = z.infer<typeof messageWebhookDataSchema>;
export type CommentReceivedWebhookData = z.infer<
  typeof commentReceivedWebhookDataSchema
>;
