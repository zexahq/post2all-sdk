import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";

import { z } from "zod";

import { Post2allApiError, type Post2allResponseMetadata } from "./errors.js";
import {
  type AccountConnectionResponse,
  accountConnectionResponseSchema,
  type AccountConnectionStart,
  accountConnectionStartSchema,
  type AccountPlatformsResponse,
  accountPlatformsResponseSchema,
  type CreateCommentAutomationInput,
  createCommentAutomationInputSchema,
  type CreateCommentAutomationResponse,
  createCommentAutomationResponseSchema,
  type DeleteCommentAutomationResponse,
  deleteCommentAutomationResponseSchema,
  type GetCommentAutomationResponse,
  getCommentAutomationResponseSchema,
  type ListCommentAutomationDeliveriesInput,
  listCommentAutomationDeliveriesInputSchema,
  type ListCommentAutomationDeliveriesResponse,
  listCommentAutomationDeliveriesResponseSchema,
  type ListCommentAutomationsInput,
  listCommentAutomationsInputSchema,
  type ListCommentAutomationsResponse,
  listCommentAutomationsResponseSchema,
  type UpdateCommentAutomationInput,
  updateCommentAutomationInputSchema,
  type UpdateCommentAutomationResponse,
  updateCommentAutomationResponseSchema,
  type AccountAnalyticsInput,
  accountAnalyticsInputSchema,
  type AccountAnalyticsPostsInput,
  accountAnalyticsPostsInputSchema,
  type AccountAnalyticsPostsResponse,
  accountAnalyticsPostsResponseSchema,
  type AccountAnalyticsResponse,
  accountAnalyticsResponseSchema,
  type ApiErrorBody,
  type ConnectAccountInput,
  type CreatePostInput,
  createPostResponseSchema,
  type CreatePostResponse,
  type DisconnectAccountResponse,
  disconnectAccountResponseSchema,
  type GetAccountResponse,
  getAccountResponseSchema,
  type GetPostResponse,
  getPostResponseSchema,
  type GetAccountPublishingOptionsResponse,
  getAccountPublishingOptionsResponseSchema,
  type ListAccountsResponse,
  listAccountsResponseSchema,
  type PublishingSchemaResponse,
  publishingSchemaResponseSchema,
  type PublishingOptionsResponse,
  type PublishingOptionsSearches,
  publishingOptionsResponseSchema,
  type CreditBillingResponse,
  creditBillingResponseSchema,
  type XApiPricingResponse,
  type UsageForecastResponse,
  usageForecastResponseSchema,
  xApiPricingResponseSchema,
  type PublishingLimitsResponse,
  publishingLimitsRequestSchema,
  publishingLimitsResponseSchema,
  type ListPostsInput,
  type ListPostsResponse,
  listPostsResponseSchema,
  type PostAnalyticsInput,
  postAnalyticsInputSchema,
  type PostAnalyticsResponse,
  postAnalyticsResponseSchema,
  type UpdatePostInput,
  type UpdatePostResponse,
  updatePostResponseSchema,
  type RetryPostInput,
  type RetryPostResponse,
  retryPostInputSchema,
  retryPostResponseSchema,
  type DeletePostResponse,
  deletePostResponseSchema,
  type DeletePublishedPostResponse,
  deletePublishedPostResponseSchema,
  type CancelPostResponse,
  cancelPostResponseSchema,
  firstCommentActionResponseSchema,
  type FirstCommentActionResponse,
  type ConfirmMediaUploadResponse,
  confirmMediaUploadResponseSchema,
  type CreateMediaUploadInput,
  type CreateMediaUploadResponse,
  createMediaUploadResponseSchema,
  createMediaUploadInputSchema,
  type UploadMediaFromUrlInput,
  type UploadMediaFromUrlResponse,
  uploadMediaFromUrlInputSchema,
  uploadMediaFromUrlResponseSchema,
  createPostInputSchema,
  listPostsInputSchema,
  accountConnectInputSchema,
  accountReconnectInputSchema,
  type Platform,
  platformSchema,
  type CreateProfileInput,
  createProfileInputSchema,
  type UpdateProfileInput,
  updateProfileInputSchema,
  type ProfileListResponse,
  profileListResponseSchema,
  type ProfileResponse,
  profileResponseSchema,
  type ProfileDeleteResponse,
  profileDeleteResponseSchema,
  type ReconnectAccountInput,
  updatePostInputSchema,
  type DeleteInboxCommentResponse,
  deleteInboxCommentResponseSchema,
  type InboxCommentResponse,
  inboxCommentResponseSchema,
  type InboxCommentSummaryInput,
  inboxCommentSummaryInputSchema,
  type InboxCommentSummaryResponse,
  inboxCommentSummaryResponseSchema,
  type InboxCommentSyncResponse,
  inboxCommentSyncResponseSchema,
  type InboxConversationResponse,
  inboxConversationResponseSchema,
  type InboxConversationSyncResponse,
  inboxConversationSyncResponseSchema,
  type InboxMessageResponse,
  inboxMessageResponseSchema,
  type InboxUnreadCountInput,
  inboxUnreadCountInputSchema,
  type InboxUnreadCountResponse,
  inboxUnreadCountResponseSchema,
  type ListInboxCommentPostsInput,
  listInboxCommentPostsInputSchema,
  type ListInboxCommentPostsResponse,
  listInboxCommentPostsResponseSchema,
  type ListInboxCommentsInput,
  listInboxCommentsInputSchema,
  type ListInboxCommentsResponse,
  listInboxCommentsResponseSchema,
  type ListInboxConversationsInput,
  listInboxConversationsInputSchema,
  type ListInboxConversationsResponse,
  listInboxConversationsResponseSchema,
  type ListInboxMessagesInput,
  listInboxMessagesInputSchema,
  type ListInboxMessagesResponse,
  listInboxMessagesResponseSchema,
  type ReplyToInboxCommentInput,
  replyToInboxCommentInputSchema,
  type ReplyToInboxCommentResponse,
  replyToInboxCommentResponseSchema,
  type SendInboxMessageInput,
  sendInboxMessageInputSchema,
  type SetInboxPostCommentsHandledInput,
  setInboxPostCommentsHandledInputSchema,
  type SetInboxPostCommentsHandledResponse,
  setInboxPostCommentsHandledResponseSchema,
  type UpdateInboxConversationInput,
  updateInboxConversationInputSchema,
} from "./types.js";

const defaultBaseUrl = "https://app.post2all.com/api/v1";
const profileScopeHeader = "x-profile-id";

const mediaContentTypes: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".mkv": "video/x-matroska",
};

function analyticsQueryString(input: {
  startDate?: string;
  endDate?: string;
  cursor?: string;
  limit?: number;
  sortBy?: string;
  sortDirection?: string;
  refresh?: boolean;
}): string {
  const query = new URLSearchParams();
  if (input.startDate !== undefined) query.set("startDate", input.startDate);
  if (input.endDate !== undefined) query.set("endDate", input.endDate);
  if (input.cursor !== undefined) query.set("cursor", input.cursor);
  if (input.limit !== undefined) query.set("limit", String(input.limit));
  if (input.sortBy !== undefined) query.set("sortBy", input.sortBy);
  if (input.sortDirection !== undefined)
    query.set("sortDirection", input.sortDirection);
  if (input.refresh !== undefined) query.set("refresh", String(input.refresh));
  const value = query.toString();
  return value ? `?${value}` : "";
}

function queryString(
  input: Record<string, string | number | boolean | undefined>,
): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) query.set(key, String(value));
  }
  const value = query.toString();
  return value ? `?${value}` : "";
}

export type Post2allClientInfo = {
  name: "cli";
  version?: string;
};

export type Post2allClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetchImplementation?: typeof fetch;
  clientInfo?: Post2allClientInfo;
  profileId?: string;
  onResponse?: (metadata: Post2allResponseMetadata) => void;
  /**
   * Redirect handling for API requests. With the default `baseUrl` this
   * defaults to `"manual"`, so a redirect surfaces as an error response and
   * the `x-api-key` header is never forwarded to its target. (`"manual"` rather
   * than `"error"` because Cloudflare Workers rejects `"error"`.) A custom
   * `baseUrl` keeps the fetch default (`"follow"`).
   */
  redirect?: RequestInit["redirect"];
};

export type Post2allRequestOptions = {
  idempotencyKey?: string;
  requestId?: string;
};

function optionalNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function responseMetadata(response: Response): Post2allResponseMetadata {
  const limit = optionalNumber(response.headers.get("ratelimit-limit"));
  const remaining = optionalNumber(response.headers.get("ratelimit-remaining"));
  const reset = optionalNumber(response.headers.get("ratelimit-reset"));
  const retryAfterSeconds = optionalNumber(response.headers.get("retry-after"));
  const hasRateLimit =
    limit !== undefined || remaining !== undefined || reset !== undefined;
  return {
    requestId: response.headers.get("x-request-id") ?? undefined,
    idempotencyReplayed:
      response.headers.get("idempotency-replayed") === "true",
    retryAfterSeconds,
    rateLimit: hasRateLimit
      ? {
          limit,
          remaining,
          resetAt: reset === undefined ? undefined : new Date(reset * 1000),
        }
      : undefined,
  };
}

export class Post2allClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImplementation: typeof fetch;
  private readonly clientInfo?: Post2allClientInfo;
  private readonly profileId?: string;
  private readonly onResponse?: (metadata: Post2allResponseMetadata) => void;
  private readonly redirect: RequestInit["redirect"];

  public constructor(options: Post2allClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? defaultBaseUrl;
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.clientInfo = options.clientInfo;
    this.profileId = options.profileId;
    this.onResponse = options.onResponse;
    this.redirect =
      options.redirect ??
      (this.baseUrl === defaultBaseUrl ? "manual" : undefined);
  }

  public forProfile(profileId: string): Post2allClient {
    const parsedProfileId = z
      .string()
      .min(1, "profileId is required")
      .parse(profileId);
    return new Post2allClient({
      apiKey: this.apiKey,
      baseUrl: this.baseUrl,
      fetchImplementation: this.fetchImplementation,
      clientInfo: this.clientInfo,
      profileId: parsedProfileId,
      onResponse: this.onResponse,
      redirect: this.redirect,
    });
  }

  public async listProfiles(
    input: { externalId?: string } = {},
  ): Promise<ProfileListResponse> {
    const query = new URLSearchParams();
    if (input.externalId !== undefined)
      query.set("externalId", input.externalId);
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    const response = await this.request(`/profiles${suffix}`, undefined, false);
    return this.parseJson(response, profileListResponseSchema);
  }

  public async getProfile(profileId: string): Promise<ProfileResponse> {
    if (!profileId) {
      throw new Post2allApiError("profileId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request(
      `/profiles/${encodeURIComponent(profileId)}`,
      undefined,
      false,
    );
    return this.parseJson(response, profileResponseSchema);
  }

  public async createProfile(
    input: CreateProfileInput,
  ): Promise<ProfileResponse> {
    input = createProfileInputSchema.parse(input);
    const response = await this.request(
      "/profiles",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      false,
    );
    return this.parseJson(response, profileResponseSchema);
  }

  public async updateProfile(
    profileId: string,
    input: UpdateProfileInput,
  ): Promise<ProfileResponse> {
    if (!profileId) {
      throw new Post2allApiError("profileId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    input = updateProfileInputSchema.parse(input);
    const response = await this.request(
      `/profiles/${encodeURIComponent(profileId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
      false,
    );
    return this.parseJson(response, profileResponseSchema);
  }

  public async deleteProfile(
    profileId: string,
  ): Promise<ProfileDeleteResponse> {
    if (!profileId) {
      throw new Post2allApiError("profileId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request(
      `/profiles/${encodeURIComponent(profileId)}`,
      { method: "DELETE" },
      false,
    );
    return this.parseJson(response, profileDeleteResponseSchema);
  }

  public async listAccounts(): Promise<ListAccountsResponse> {
    const response = await this.request("/accounts");
    return this.parseJson(response, listAccountsResponseSchema);
  }

  public async listAccountPlatforms(): Promise<AccountPlatformsResponse> {
    const response = await this.request("/accounts/platforms");
    return this.parseJson(response, accountPlatformsResponseSchema);
  }

  public async getAccount(accountId: string): Promise<GetAccountResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}`,
    );
    return this.parseJson(response, getAccountResponseSchema);
  }

  public async connectAccount(
    platform: Platform,
    input: ConnectAccountInput = {},
  ): Promise<AccountConnectionStart> {
    platform = platformSchema.parse(platform);
    input = accountConnectInputSchema(platform).parse(
      input,
    ) as ConnectAccountInput;
    const response = await this.request(
      `/accounts/connect/${encodeURIComponent(platform)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return this.parseJson(response, accountConnectionStartSchema);
  }

  public async getAccountConnection(
    connectionId: string,
  ): Promise<AccountConnectionResponse> {
    if (!connectionId) {
      throw new Post2allApiError("connectionId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request(
      `/accounts/connections/${encodeURIComponent(connectionId)}`,
    );
    return this.parseJson(response, accountConnectionResponseSchema);
  }

  public async reconnectAccount(
    accountId: string,
    input: ReconnectAccountInput = {},
  ): Promise<AccountConnectionStart> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    input = accountReconnectInputSchema.parse(input);
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}/reconnect`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return this.parseJson(response, accountConnectionStartSchema);
  }

  public async disconnectAccount(
    accountId: string,
  ): Promise<DisconnectAccountResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}`,
      {
        method: "DELETE",
      },
    );
    return this.parseJson(response, disconnectAccountResponseSchema);
  }

  public async setAccountProfile(
    accountId: string,
    profileId: string | null,
  ): Promise<GetAccountResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    if (profileId !== null)
      z.string().min(1, "profileId is required").parse(profileId);
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId }),
      },
      false,
    );
    return this.parseJson(response, getAccountResponseSchema);
  }

  public async getAccountAnalytics(
    accountId: string,
    input: AccountAnalyticsInput = {},
  ): Promise<AccountAnalyticsResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    input = accountAnalyticsInputSchema.parse(input);
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}/analytics${analyticsQueryString(input)}`,
    );
    return this.parseJson(response, accountAnalyticsResponseSchema);
  }

  public async listAccountAnalyticsPosts(
    accountId: string,
    input: AccountAnalyticsPostsInput = {},
  ): Promise<AccountAnalyticsPostsResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    input = accountAnalyticsPostsInputSchema.parse(input);
    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}/analytics/posts${analyticsQueryString(input)}`,
    );
    return this.parseJson(response, accountAnalyticsPostsResponseSchema);
  }

  public async getPublishingSchema(
    accountIds: string[],
  ): Promise<PublishingSchemaResponse> {
    if (accountIds.length === 0) {
      throw new Post2allApiError("At least one accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request("/publishing-schema", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountIds }),
    });
    return this.parseJson(response, publishingSchemaResponseSchema);
  }

  public async getAccountPublishingOptions(
    accountId: string,
  ): Promise<GetAccountPublishingOptionsResponse> {
    if (!accountId) {
      throw new Post2allApiError("accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(
      `/accounts/${encodeURIComponent(accountId)}/publishing-options`,
    );
    return this.parseJson(response, getAccountPublishingOptionsResponseSchema);
  }

  /**
   * Account-dependent publishing values. Pass `searches.reelAudioSearch` to look up Instagram
   * Reel audio for accounts whose publishing schema lists the `reelAudio` lookup.
   */
  public async getPublishingOptions(
    accountIds: string[],
    searches: PublishingOptionsSearches = {},
  ): Promise<PublishingOptionsResponse> {
    if (accountIds.length === 0) {
      throw new Post2allApiError("At least one accountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const response = await this.request("/publishing-options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountIds,
        ...(searches.reelAudioSearch
          ? { reelAudioSearch: searches.reelAudioSearch }
          : {}),
      }),
    });
    return this.parseJson(response, publishingOptionsResponseSchema);
  }

  public async getBilling(): Promise<CreditBillingResponse> {
    const response = await this.request("/billing", undefined, false);
    return this.parseJson(response, creditBillingResponseSchema);
  }

  /**
   * Trial and X post allowance, what scheduled posts will need, and how many are projected to
   * fail at publish time. Credit workspaces return `applicable: false`.
   */
  public async getUsage(): Promise<UsageForecastResponse> {
    const response = await this.request("/usage", undefined, false);
    return this.parseJson(response, usageForecastResponseSchema);
  }

  public async getXApiPricing(): Promise<XApiPricingResponse> {
    const response = await this.request("/billing/x-pricing", undefined, false);
    return this.parseJson(response, xApiPricingResponseSchema);
  }

  public async getPublishingLimits(
    accountIds: string[],
  ): Promise<PublishingLimitsResponse> {
    const input = publishingLimitsRequestSchema.parse({ accountIds });
    const response = await this.request("/publishing-limits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, publishingLimitsResponseSchema);
  }

  public async createPost(
    input: CreatePostInput,
    options: Post2allRequestOptions = {},
  ): Promise<CreatePostResponse> {
    input = createPostInputSchema.parse(input);

    const response = await this.request("/posts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.idempotencyKey
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
        ...(options.requestId ? { "X-Request-Id": options.requestId } : {}),
      },
      body: JSON.stringify(input),
    });

    return this.parseJson(response, createPostResponseSchema);
  }

  public async createMediaUpload(
    input: CreateMediaUploadInput,
  ): Promise<CreateMediaUploadResponse> {
    input = createMediaUploadInputSchema.parse(input);
    const response = await this.request("/media/uploads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, createMediaUploadResponseSchema);
  }

  public async confirmMediaUpload(
    mediaId: string,
  ): Promise<ConfirmMediaUploadResponse> {
    const response = await this.request(
      `/media/uploads/${encodeURIComponent(mediaId)}/confirm`,
      { method: "POST" },
    );
    return this.parseJson(response, confirmMediaUploadResponseSchema);
  }

  public async uploadMediaFromUrl(
    url: string,
    filename?: string,
  ): Promise<UploadMediaFromUrlResponse> {
    const input: UploadMediaFromUrlInput = uploadMediaFromUrlInputSchema.parse({
      url,
      ...(filename ? { filename } : {}),
    });
    const response = await this.request("/media/uploads/from-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, uploadMediaFromUrlResponseSchema);
  }

  public async uploadMedia(path: string): Promise<ConfirmMediaUploadResponse> {
    const contentType = mediaContentTypes[extname(path).toLowerCase()];
    if (!contentType) {
      throw new Post2allApiError(`Unsupported media file: ${path}`, {
        status: 400,
        code: "UNSUPPORTED_MEDIA",
      });
    }
    const file = await stat(path);
    if (!file.isFile()) {
      throw new Post2allApiError(`Media path is not a file: ${path}`, {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    const pending = await this.createMediaUpload({
      filename: basename(path),
      contentType,
      fileSize: file.size,
    });
    const response = await this.fetchImplementation(pending.upload.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": contentType },
      body: await readFile(path),
    });
    if (!response.ok) {
      throw new Post2allApiError(
        `Media upload failed with status ${response.status}`,
        { status: response.status, code: "MEDIA_UPLOAD_FAILED" },
      );
    }
    return this.confirmMediaUpload(pending.upload.mediaId);
  }

  public async listPosts(
    input: ListPostsInput = {},
  ): Promise<ListPostsResponse> {
    input = listPostsInputSchema.parse(input);
    const query = new URLSearchParams();

    if (input.page !== undefined) {
      query.set("page", String(input.page));
    }

    if (input.limit !== undefined) {
      query.set("limit", String(input.limit));
    }

    if (input.status !== undefined) {
      query.set("status", input.status);
    }

    const queryString = query.toString();
    const path = queryString.length > 0 ? `/posts?${queryString}` : "/posts";

    const response = await this.request(path);
    return this.parseJson(response, listPostsResponseSchema);
  }

  public async getPost(postId: string): Promise<GetPostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(`/posts/${encodeURIComponent(postId)}`);
    return this.parseJson(response, getPostResponseSchema);
  }

  public async getPostAnalytics(
    postId: string,
    input: PostAnalyticsInput = {},
  ): Promise<PostAnalyticsResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    input = postAnalyticsInputSchema.parse(input);
    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}/analytics${analyticsQueryString(input)}`,
    );
    return this.parseJson(response, postAnalyticsResponseSchema);
  }

  public async updatePost(
    postId: string,
    input: UpdatePostInput,
  ): Promise<UpdatePostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    input = updatePostInputSchema.parse(input);

    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );

    return this.parseJson(response, updatePostResponseSchema);
  }

  public async deletePost(postId: string): Promise<DeletePostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}`,
      { method: "DELETE" },
    );

    return this.parseJson(response, deletePostResponseSchema);
  }

  public async retryPost(
    postId: string,
    input: RetryPostInput = {},
  ): Promise<RetryPostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    input = retryPostInputSchema.parse(input);
    const response = await this.request(
      "/posts/" + encodeURIComponent(postId) + "/retry",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      },
    );
    return this.parseJson(response, retryPostResponseSchema);
  }

  /** Re-queue a first comment whose delivery definitively failed. */
  public async retryFirstComment(
    postId: string,
    postAccountId: string,
  ): Promise<FirstCommentActionResponse> {
    return this.firstCommentAction(postId, postAccountId, "retry");
  }

  /** Cancel a first comment that has not been sent yet. */
  public async cancelFirstComment(
    postId: string,
    postAccountId: string,
  ): Promise<FirstCommentActionResponse> {
    return this.firstCommentAction(postId, postAccountId, "cancel");
  }

  private async firstCommentAction(
    postId: string,
    postAccountId: string,
    action: "retry" | "cancel",
  ): Promise<FirstCommentActionResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    if (!postAccountId) {
      throw new Post2allApiError("postAccountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}/targets/${encodeURIComponent(postAccountId)}/first-comment/${action}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    return this.parseJson(response, firstCommentActionResponseSchema);
  }

  public async deletePublishedPost(
    postId: string,
    postAccountId: string,
  ): Promise<DeletePublishedPostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    if (!postAccountId) {
      throw new Post2allApiError("postAccountId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}/published`,
      {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postAccountId }),
      },
    );
    return this.parseJson(response, deletePublishedPostResponseSchema);
  }

  public async cancelPost(postId: string): Promise<CancelPostResponse> {
    if (!postId) {
      throw new Post2allApiError("postId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }

    const response = await this.request(
      `/posts/${encodeURIComponent(postId)}/cancel`,
      { method: "POST" },
    );

    return this.parseJson(response, cancelPostResponseSchema);
  }

  /**
   * List comment automations (comment → DM and/or public reply on one Instagram post, or on all
   * posts of an account with `scope: "account"`).
   * A client scoped with `forProfile()` lists only that profile's accounts.
   */
  public async listCommentAutomations(
    input: ListCommentAutomationsInput = {},
  ): Promise<ListCommentAutomationsResponse> {
    input = listCommentAutomationsInputSchema.parse(input);
    const query = new URLSearchParams();
    if (input.accountId !== undefined) query.set("accountId", input.accountId);
    if (input.enabled !== undefined)
      query.set("enabled", String(input.enabled));
    if (input.status !== undefined) query.set("status", input.status);
    if (input.scope !== undefined) query.set("scope", input.scope);
    if (input.cursor !== undefined) query.set("cursor", input.cursor);
    if (input.limit !== undefined) query.set("limit", String(input.limit));
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    const response = await this.request(`/comment-automations${suffix}`);
    return this.parseJson(response, listCommentAutomationsResponseSchema);
  }

  /**
   * Create a comment automation on an existing Instagram post, published through post2all or
   * not. If the post already has one in this workspace it is updated (`created: false`). With
   * `scope: "account"` it runs on every post of the account instead (keywords only, always new).
   */
  public async createCommentAutomation(
    input: CreateCommentAutomationInput,
    options: Post2allRequestOptions = {},
  ): Promise<CreateCommentAutomationResponse> {
    input = createCommentAutomationInputSchema.parse(input);
    const response = await this.request("/comment-automations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.idempotencyKey
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
        ...(options.requestId ? { "X-Request-Id": options.requestId } : {}),
      },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, createCommentAutomationResponseSchema);
  }

  public async getCommentAutomation(
    automationId: string,
  ): Promise<GetCommentAutomationResponse> {
    const response = await this.request(
      this.commentAutomationPath(automationId),
    );
    return this.parseJson(response, getCommentAutomationResponseSchema);
  }

  /**
   * Change rules (merged over the stored ones), pause (`enabled: false`) or resume, and for
   * automations on all posts replace the posts left out (`excludedPostIds`).
   */
  public async updateCommentAutomation(
    automationId: string,
    input: UpdateCommentAutomationInput,
  ): Promise<UpdateCommentAutomationResponse> {
    const path = this.commentAutomationPath(automationId);
    input = updateCommentAutomationInputSchema.parse(input);
    const response = await this.request(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, updateCommentAutomationResponseSchema);
  }

  public async deleteCommentAutomation(
    automationId: string,
  ): Promise<DeleteCommentAutomationResponse> {
    const response = await this.request(
      this.commentAutomationPath(automationId),
      { method: "DELETE" },
    );
    return this.parseJson(response, deleteCommentAutomationResponseSchema);
  }

  /** Newest first: each matching comment and whether the DM/public reply went out. */
  public async listCommentAutomationDeliveries(
    automationId: string,
    input: ListCommentAutomationDeliveriesInput = {},
  ): Promise<ListCommentAutomationDeliveriesResponse> {
    const path = this.commentAutomationPath(automationId);
    input = listCommentAutomationDeliveriesInputSchema.parse(input);
    const query = new URLSearchParams();
    if (input.cursor !== undefined) query.set("cursor", input.cursor);
    if (input.limit !== undefined) query.set("limit", String(input.limit));
    const suffix = query.size > 0 ? `?${query.toString()}` : "";
    const response = await this.request(`${path}/deliveries${suffix}`);
    return this.parseJson(
      response,
      listCommentAutomationDeliveriesResponseSchema,
    );
  }

  private commentAutomationPath(automationId: string): string {
    if (!automationId) {
      throw new Post2allApiError("automationId is required", {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    return `/comment-automations/${encodeURIComponent(automationId)}`;
  }

  // ─── Inbox (DMs) ───────────────────────────────────────────────────────────

  /**
   * List DM conversations (Instagram and Bluesky) on accounts with Inbox turned on.
   * `meta.failedAccounts` names accounts that could not be read.
   * A client scoped with `forProfile()` lists only that profile's accounts.
   */
  public async listInboxConversations(
    input: ListInboxConversationsInput = {},
  ): Promise<ListInboxConversationsResponse> {
    input = listInboxConversationsInputSchema.parse(input);
    const response = await this.request(
      `/inbox/conversations${queryString(input)}`,
    );
    return this.parseJson(response, listInboxConversationsResponseSchema);
  }

  public async getInboxConversation(
    conversationId: string,
  ): Promise<InboxConversationResponse> {
    const response = await this.request(
      this.inboxConversationPath(conversationId),
    );
    return this.parseJson(response, inboxConversationResponseSchema);
  }

  /** Archive (`status: "archived"`) or restore (`status: "active"`). Changes post2all only. */
  public async updateInboxConversation(
    conversationId: string,
    input: UpdateInboxConversationInput,
  ): Promise<InboxConversationResponse> {
    const path = this.inboxConversationPath(conversationId);
    input = updateInboxConversationInputSchema.parse(input);
    const response = await this.request(path, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, inboxConversationResponseSchema);
  }

  /** Messages of one conversation, newest first. Reading marks nothing read. */
  public async listInboxMessages(
    conversationId: string,
    input: ListInboxMessagesInput = {},
  ): Promise<ListInboxMessagesResponse> {
    const path = this.inboxConversationPath(conversationId);
    input = listInboxMessagesInputSchema.parse(input);
    const response = await this.request(
      `${path}/messages${queryString(input)}`,
    );
    return this.parseJson(response, listInboxMessagesResponseSchema);
  }

  /**
   * Send a DM in an existing conversation. Instagram allows it only for 24 hours after the
   * person's last message (`MESSAGING_WINDOW_CLOSED` otherwise). Pass `idempotencyKey` so a
   * retry cannot send the message twice.
   */
  public async sendInboxMessage(
    conversationId: string,
    input: SendInboxMessageInput,
    options: Post2allRequestOptions = {},
  ): Promise<InboxMessageResponse> {
    const path = this.inboxConversationPath(conversationId);
    input = sendInboxMessageInputSchema.parse(input);
    const response = await this.request(`${path}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.idempotencyKey
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
        ...(options.requestId ? { "X-Request-Id": options.requestId } : {}),
      },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, inboxMessageResponseSchema);
  }

  /** Clear the unread count in post2all. On Bluesky it also clears the account's own unread state. */
  public async markInboxConversationRead(
    conversationId: string,
  ): Promise<InboxConversationResponse> {
    const response = await this.request(
      `${this.inboxConversationPath(conversationId)}/read`,
      { method: "POST" },
    );
    return this.parseJson(response, inboxConversationResponseSchema);
  }

  /** Queue a DM sync for one account. Allowed once every 2 minutes per account. */
  public async syncInboxConversations(
    accountId: string,
  ): Promise<InboxConversationSyncResponse> {
    const response = await this.request("/inbox/conversations/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: this.requiredId(accountId, "accountId"),
      }),
    });
    return this.parseJson(response, inboxConversationSyncResponseSchema);
  }

  /** Unread and needs-reply counts over active conversations, in total and per account. */
  public async getInboxUnreadCount(
    input: InboxUnreadCountInput = {},
  ): Promise<InboxUnreadCountResponse> {
    input = inboxUnreadCountInputSchema.parse(input);
    const response = await this.request(
      `/inbox/unread-count${queryString(input)}`,
    );
    return this.parseJson(response, inboxUnreadCountResponseSchema);
  }

  // ─── Engagement (comments) ─────────────────────────────────────────────────

  /**
   * List comments (Instagram, Facebook Pages and Bluesky) on accounts with Engagement turned
   * on. Pending comments by default.
   */
  public async listInboxComments(
    input: ListInboxCommentsInput = {},
  ): Promise<ListInboxCommentsResponse> {
    input = listInboxCommentsInputSchema.parse(input);
    const response = await this.request(`/inbox/comments${queryString(input)}`);
    return this.parseJson(response, listInboxCommentsResponseSchema);
  }

  /** Posts that have comments, with stored and pending counts. */
  public async listInboxCommentPosts(
    input: ListInboxCommentPostsInput = {},
  ): Promise<ListInboxCommentPostsResponse> {
    input = listInboxCommentPostsInputSchema.parse(input);
    const response = await this.request(
      `/inbox/comments/posts${queryString(input)}`,
    );
    return this.parseJson(response, listInboxCommentPostsResponseSchema);
  }

  /** Pending comment counts per account, with the last sync time and error. */
  public async getInboxCommentSummary(
    input: InboxCommentSummaryInput = {},
  ): Promise<InboxCommentSummaryResponse> {
    input = inboxCommentSummaryInputSchema.parse(input);
    const response = await this.request(
      `/inbox/comments/summary${queryString(input)}`,
    );
    return this.parseJson(response, inboxCommentSummaryResponseSchema);
  }

  /**
   * Reply publicly to a comment and mark it handled. Pass `idempotencyKey` so a retry cannot
   * post the reply twice.
   */
  public async replyToInboxComment(
    commentId: string,
    input: ReplyToInboxCommentInput,
    options: Post2allRequestOptions = {},
  ): Promise<ReplyToInboxCommentResponse> {
    const path = this.inboxCommentPath(commentId);
    input = replyToInboxCommentInputSchema.parse(input);
    const response = await this.request(`${path}/reply`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.idempotencyKey
          ? { "Idempotency-Key": options.idempotencyKey }
          : {}),
        ...(options.requestId ? { "X-Request-Id": options.requestId } : {}),
      },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, replyToInboxCommentResponseSchema);
  }

  /** Hide a comment on the platform. */
  public async hideInboxComment(
    commentId: string,
  ): Promise<InboxCommentResponse> {
    const response = await this.request(
      `${this.inboxCommentPath(commentId)}/hide`,
      { method: "POST" },
    );
    return this.parseJson(response, inboxCommentResponseSchema);
  }

  /** Show a hidden comment again on the platform. */
  public async unhideInboxComment(
    commentId: string,
  ): Promise<InboxCommentResponse> {
    const response = await this.request(
      `${this.inboxCommentPath(commentId)}/hide`,
      { method: "DELETE" },
    );
    return this.parseJson(response, inboxCommentResponseSchema);
  }

  /** Mark one comment handled, or put it back to pending. Changes post2all only. */
  public async setInboxCommentHandled(
    commentId: string,
    handled: boolean,
  ): Promise<InboxCommentResponse> {
    const path = this.inboxCommentPath(commentId);
    const response = await this.request(`${path}/handled`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handled: z.boolean().parse(handled) }),
    });
    return this.parseJson(response, inboxCommentResponseSchema);
  }

  /**
   * Mark every pending comment on one post handled, or put the given `ids` back to pending.
   * Changes post2all only.
   */
  public async setInboxPostCommentsHandled(
    input: SetInboxPostCommentsHandledInput,
  ): Promise<SetInboxPostCommentsHandledResponse> {
    input = setInboxPostCommentsHandledInputSchema.parse(input);
    const response = await this.request("/inbox/comments/handled", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    return this.parseJson(response, setInboxPostCommentsHandledResponseSchema);
  }

  /** Delete the comment on the platform. This cannot be undone. */
  public async deleteInboxComment(
    commentId: string,
  ): Promise<DeleteInboxCommentResponse> {
    const response = await this.request(this.inboxCommentPath(commentId), {
      method: "DELETE",
    });
    return this.parseJson(response, deleteInboxCommentResponseSchema);
  }

  /** Fetch new comments for one account now. Allowed once every 60 seconds per account. */
  public async syncInboxComments(
    accountId: string,
  ): Promise<InboxCommentSyncResponse> {
    const response = await this.request("/inbox/comments/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        accountId: this.requiredId(accountId, "accountId"),
      }),
    });
    return this.parseJson(response, inboxCommentSyncResponseSchema);
  }

  private requiredId(value: string, name: string): string {
    if (!value) {
      throw new Post2allApiError(`${name} is required`, {
        status: 400,
        code: "INVALID_REQUEST",
      });
    }
    return value;
  }

  private inboxConversationPath(conversationId: string): string {
    return `/inbox/conversations/${encodeURIComponent(this.requiredId(conversationId, "conversationId"))}`;
  }

  private inboxCommentPath(commentId: string): string {
    return `/inbox/comments/${encodeURIComponent(this.requiredId(commentId, "commentId"))}`;
  }

  private async request(
    path: string,
    init?: RequestInit,
    scoped = true,
  ): Promise<Response> {
    const response = await this.fetchImplementation(`${this.baseUrl}${path}`, {
      ...(this.redirect ? { redirect: this.redirect } : {}),
      ...init,
      headers: {
        "x-api-key": this.apiKey,
        ...(this.clientInfo
          ? { "x-post2all-client": this.clientInfo.name }
          : {}),
        ...(this.clientInfo?.version
          ? { "x-post2all-client-version": this.clientInfo.version }
          : {}),
        ...(scoped && this.profileId
          ? { [profileScopeHeader]: this.profileId }
          : {}),
        ...init?.headers,
      },
    });

    const metadata = responseMetadata(response);
    this.onResponse?.(metadata);

    if (!response.ok) {
      throw await this.createApiError(response, metadata);
    }

    return response;
  }

  private async parseJson<T>(
    response: Response,
    schema: z.ZodSchema<T>,
  ): Promise<T> {
    let payload: unknown;

    try {
      payload = await response.json();
    } catch {
      throw new Post2allApiError("API returned invalid JSON", {
        status: response.status,
        code: "INVALID_RESPONSE",
        metadata: responseMetadata(response),
      });
    }

    const parsed = schema.safeParse(payload);
    if (!parsed.success) {
      throw new Post2allApiError("API response did not match expected schema", {
        status: response.status,
        code: "INVALID_RESPONSE",
        details: parsed.error.flatten(),
        metadata: responseMetadata(response),
      });
    }

    return parsed.data;
  }

  private async createApiError(
    response: Response,
    metadata: Post2allResponseMetadata,
  ): Promise<Post2allApiError> {
    let payload: ApiErrorBody | undefined;

    try {
      payload = (await response.json()) as ApiErrorBody;
    } catch {
      payload = undefined;
    }

    const code = payload?.error?.code ?? "HTTP_ERROR";
    const message =
      payload?.error?.message ??
      `Request failed with status ${response.status}`;

    return new Post2allApiError(message, {
      status: response.status,
      code,
      details: payload,
      metadata,
    });
  }
}
