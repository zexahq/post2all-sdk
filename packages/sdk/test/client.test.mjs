import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  Post2allApiError,
  Post2allClient,
  WEBHOOK_EVENT_TYPES,
  commentReceivedWebhookDataSchema,
  instagramSettingsSchema,
  messageWebhookDataSchema,
  messagingWindowExpiredAt,
  postMediaInputSchema,
  webhookEventEnvelopeSchema,
  verifyWebhookSignature,
} from "../dist/index.js";

function accountListResponse() {
  return Response.json({ accounts: [] });
}

test("CLI client info is sent as observability headers", async () => {
  let headers;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    clientInfo: { name: "cli", version: "0.3.0" },
    fetchImplementation: async (_url, init) => {
      headers = new Headers(init?.headers);
      return accountListResponse();
    },
  });

  await client.listAccounts();

  assert.equal(headers?.get("x-post2all-client"), "cli");
  assert.equal(headers?.get("x-post2all-client-version"), "0.3.0");
});

test("direct SDK usage does not claim to be the CLI", async () => {
  let headers;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      headers = new Headers(init?.headers);
      return accountListResponse();
    },
  });

  await client.listAccounts();

  assert.equal(headers?.get("x-post2all-client"), null);
  assert.equal(headers?.get("x-post2all-client-version"), null);
});

test("API requests refuse redirects by default so the API key is not forwarded", async () => {
  const seen = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    fetchImplementation: async (_url, init) => {
      seen.push(init?.redirect);
      return accountListResponse();
    },
  });

  await client.listAccounts();
  await client.forProfile("prof_123").listAccounts();

  assert.deepEqual(seen, ["manual", "manual"]);
});

test("a custom baseUrl keeps the fetch redirect default", async () => {
  const seen = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      seen.push(init?.redirect);
      return accountListResponse();
    },
  });

  await client.listAccounts();

  assert.deepEqual(seen, [undefined]);
});

test("redirect handling can be opted back into following", async () => {
  let redirect;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    redirect: "follow",
    fetchImplementation: async (_url, init) => {
      redirect = init?.redirect;
      return accountListResponse();
    },
  });

  await client.listAccounts();

  assert.equal(redirect, "follow");
});

test("response metadata exposes request, rate-limit, retry, and replay headers", async () => {
  let metadata;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    onResponse: (value) => {
      metadata = value;
    },
    fetchImplementation: async () =>
      Response.json(
        { accounts: [] },
        {
          headers: {
            "X-Request-Id": "req_123",
            "RateLimit-Limit": "100000",
            "RateLimit-Remaining": "99999",
            "RateLimit-Reset": "1800000000",
            "Retry-After": "2",
            "Idempotency-Replayed": "true",
          },
        },
      ),
  });

  await client.listAccounts();

  assert.equal(metadata?.requestId, "req_123");
  assert.equal(metadata?.rateLimit?.limit, 100000);
  assert.equal(metadata?.rateLimit?.remaining, 99999);
  assert.equal(metadata?.rateLimit?.resetAt?.getTime(), 1_800_000_000_000);
  assert.equal(metadata?.retryAfterSeconds, 2);
  assert.equal(metadata?.idempotencyReplayed, true);
});

test("forProfile scopes account and post requests with x-profile-id", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      calls.push({ url: String(url), headers: new Headers(init?.headers) });
      return accountListResponse();
    },
  }).forProfile("profile-1");

  await client.listAccounts();

  assert.equal(calls[0]?.headers.get("x-profile-id"), "profile-1");
  assert.equal(calls[0]?.headers.get("x-post2all-profile-id"), null);
});

test("credit billing is organization-wide and publishing limits preserve profile scope", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      const path = new URL(String(url)).pathname;
      calls.push({
        path,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (path.endsWith("/billing")) {
        return Response.json({
          organizationType: "credit",
          currency: "USD",
          status: "active",
          hasAccess: true,
          balanceMicros: 10_000_000,
          meteredThrough: "2026-09-16T00:00:00.000Z",
          connectedAccountCount: 1,
          marginalMonthlyPriceMicros: 3_000_000,
          projectedMonthlyMicros: 3_000_000,
          projectedDailyMicros: 100_000,
          xUsage: {
            periodStart: "2026-09-01T00:00:00.000Z",
            periodEnd: "2026-10-01T00:00:00.000Z",
            spendMicros: 0,
            spendAlertMicros: null,
            operations: {
              contentCreate: {
                count: 0,
                spendMicros: 0,
              },
              contentCreateWithUrl: {
                count: 0,
                spendMicros: 0,
              },
            },
          },
        });
      }
      return Response.json({
        organizationType: "credit",
        enforcement: "defer",
        snapshotAt: "2026-09-17T12:00:00.000Z",
        accounts: [
          {
            accountId: "account-1",
            platform: "instagram",
            rollingHour: { limit: 25, used: 2, remaining: 23 },
            rolling24Hours: { limit: 100, used: 10, remaining: 90 },
            availableNow: true,
            nextAvailableAt: null,
          },
        ],
      });
    },
  }).forProfile("profile-1");

  const billing = await client.getBilling();
  const limits = await client.getPublishingLimits(["account-1"]);

  assert.equal(billing.currency, "USD");
  assert.equal(limits.accounts[0]?.rollingHour.remaining, 23);
  assert.equal(calls[0]?.headers.get("x-profile-id"), null);
  assert.equal(calls[1]?.headers.get("x-profile-id"), "profile-1");
  assert.deepEqual(calls[1]?.body, { accountIds: ["account-1"] });
});

test("credit X pricing exposes exact pass-through rates", async () => {
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async () =>
      Response.json({
        currency: "USD",
        markupPercent: 0,
        source: "https://docs.x.com/x-api/getting-started/pricing",
        lastVerified: "2026-09-19",
        operations: [
          {
            operation: "content_create",
            displayName: "X API: Post create",
            priceMicros: 15_000,
          },
          {
            operation: "content_create_with_url",
            displayName: "X API: Post create with URL",
            priceMicros: 200_000,
          },
        ],
      }),
  });

  const pricing = await client.getXApiPricing();
  assert.equal(pricing.markupPercent, 0);
  assert.equal(pricing.operations[1]?.priceMicros, 200_000);
});

test("usage forecast and post warnings are parsed additively", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET" });
      if (String(url).endsWith("/usage")) {
        return Response.json({
          applicable: true,
          organizationType: "standard",
          isTrialing: true,
          period: {
            start: "2026-11-05T10:00:00.000Z",
            end: "2026-11-19T10:00:00.000Z",
          },
          xLinkPostUnits: 13,
          limits: [
            {
              kind: "x_post_units",
              limit: 15,
              used: 0,
              scheduled: 27,
              needed: 27,
              remainingNow: 15,
              remaining: 0,
              projectedFailures: 12,
              targetCount: 15,
              linkTargetCount: 1,
            },
          ],
          upgradeUrl: "https://app.post2all.com/acme/billing",
          warnings: ["12 scheduled X posts will fail."],
        });
      }
      return Response.json(
        {
          post: {
            id: "post-1",
            status: "scheduled",
            createdAt: "2026-11-10T00:00:00.000Z",
            mediaCount: 0,
            targetCount: 0,
            targets: [],
          },
          warnings: ["12 scheduled X posts will fail."],
        },
        { status: 201 },
      );
    },
  });

  const usage = await client.getUsage();
  assert.equal(usage.applicable, true);
  assert.equal(usage.applicable && usage.limits[0]?.projectedFailures, 12);
  assert.equal(calls[0]?.url, "https://example.test/api/v1/usage");

  const created = await client.createPost({
    content: "hello",
    delivery: { mode: "draft" },
  });
  assert.deepEqual(created.warnings, ["12 scheduled X posts will fail."]);
});

test("profile lifecycle methods use the public profile endpoints without profile scoping", async () => {
  const calls = [];
  const profile = {
    id: "profile-1",
    name: "Customer One",
    externalId: "customer-1",
    metadata: {},
    createdAt: "2026-09-13T00:00:00.000Z",
    updatedAt: "2026-09-13T00:00:00.000Z",
  };
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      const path = new URL(String(url)).pathname;
      calls.push({
        url: String(url),
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: init?.body ? JSON.parse(init.body) : undefined,
      });
      if (path.endsWith("/profiles") && (init?.method ?? "GET") === "GET") {
        return Response.json({ profiles: [profile] });
      }
      if (path.endsWith("/profiles") && init?.method === "POST") {
        return Response.json({ profile });
      }
      if (path.endsWith("/profiles/profile-1") && init?.method === "PATCH") {
        return Response.json({ profile: { ...profile, name: "Renamed" } });
      }
      if (path.endsWith("/profiles/profile-1") && init?.method === "DELETE") {
        return Response.json({ success: true });
      }
      return Response.json({ profile });
    },
  }).forProfile("profile-1");

  const listed = await client.listProfiles();
  await client.createProfile({
    name: "Customer One",
    externalId: "customer-1",
  });
  await client.getProfile("profile-1");
  const updated = await client.updateProfile("profile-1", { name: "Renamed" });
  const deleted = await client.deleteProfile("profile-1");

  assert.equal(listed.profiles[0]?.id, "profile-1");
  assert.equal(updated.profile.name, "Renamed");
  assert.equal(deleted.success, true);
  assert.equal(
    calls.every((call) => call.headers.get("x-profile-id") === null),
    true,
  );
});

test("setAccountProfile sends nullable profile assignment", async () => {
  let requestedInit;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      requestedInit = init;
      return Response.json({
        account: {
          id: "account-1",
          profileId: null,
          platform: "instagram",
          platformAccountId: "ig-1",
          username: "creator",
          displayName: "Creator",
          avatarUrl: null,
          status: "active",
          lastError: null,
          reconnectable: true,
          connectionType: "oauth",
          supportedPostTypes: { text: true, image: true, video: true },
          createdAt: "2026-09-12T12:00:00.000Z",
        },
      });
    },
  });

  const result = await client.setAccountProfile("account-1", null);
  assert.equal(requestedInit?.method, "PATCH");
  assert.deepEqual(JSON.parse(requestedInit?.body), { profileId: null });
  assert.equal(result.account.profileId, null);
});

test("setAccountProfile remains an organization-level management action", async () => {
  let headers;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      headers = new Headers(init?.headers);
      return Response.json({
        account: {
          id: "account-1",
          profileId: "profile-2",
          platform: "instagram",
          platformAccountId: "ig-1",
          username: "creator",
          displayName: "Creator",
          avatarUrl: null,
          status: "active",
          lastError: null,
          reconnectable: true,
          connectionType: "oauth",
          supportedPostTypes: { text: true, image: true, video: true },
          createdAt: "2026-09-12T12:00:00.000Z",
        },
      });
    },
  }).forProfile("profile-1");

  await client.setAccountProfile("account-1", "profile-2");
  assert.equal(headers?.get("x-profile-id"), null);
});

test("connectAccount starts a headless OAuth connection with caller redirect", async () => {
  let requestedUrl;
  let requestedInit;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      requestedUrl = String(url);
      requestedInit = init;
      return Response.json({
        type: "oauth",
        connectionId: "conn-1",
        authorizationUrl: "https://instagram.com/oauth/authorize?state=conn-1",
        expiresAt: "2026-09-12T13:15:00.000Z",
      });
    },
  });

  const result = await client.connectAccount("instagram", {
    redirectUrl: "https://client.example/social/callback",
  });

  assert.equal(
    requestedUrl,
    "https://example.test/api/v1/accounts/connect/instagram",
  );
  assert.equal(requestedInit?.method, "POST");
  assert.deepEqual(JSON.parse(requestedInit?.body), {
    redirectUrl: "https://client.example/social/callback",
  });
  assert.equal(result.type, "oauth");
  assert.equal(result.connectionId, "conn-1");
});

test("connectAccount sends the Instagram connection method and rejects it elsewhere", async () => {
  const bodies = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      bodies.push(JSON.parse(init?.body));
      return Response.json({
        type: "oauth",
        connectionId: "conn-fb",
        authorizationUrl:
          "https://www.facebook.com/v25.0/dialog/oauth?state=conn-fb",
        expiresAt: "2026-09-12T13:15:00.000Z",
      });
    },
  });

  const result = await client.connectAccount("instagram", {
    connectionMethod: "facebook_login",
    redirectUrl: "https://client.example/social/callback",
  });
  assert.equal(result.connectionId, "conn-fb");
  assert.deepEqual(bodies, [
    {
      connectionMethod: "facebook_login",
      redirectUrl: "https://client.example/social/callback",
    },
  ]);

  await assert.rejects(() =>
    client.connectAccount("instagram", { connectionMethod: "tiktok_login" }),
  );
  await assert.rejects(() =>
    client.connectAccount("facebook", { connectionMethod: "facebook_login" }),
  );
  assert.equal(bodies.length, 1);
});

test("connectAccount validates Wircle credentials before making a request", async () => {
  let requests = 0;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async () => {
      requests += 1;
      return Response.json({});
    },
  });

  await assert.rejects(() => client.connectAccount("wircle", {}));
  assert.equal(requests, 0);
});

test("account lifecycle methods use the public account endpoints", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET" });
      const path = new URL(String(url)).pathname;

      if (path.endsWith("/accounts/platforms")) {
        return Response.json({
          platforms: [],
          usage: {
            totalConnected: 0,
            maxConnectedAccounts: 10,
            remainingSlots: 10,
            canConnectMore: true,
          },
        });
      }
      if (path.endsWith("/accounts/connections/conn-1")) {
        return Response.json({
          connectionId: "conn-1",
          platform: "instagram",
          type: "oauth",
          status: "connected",
          expiresAt: "2026-09-12T14:00:00.000Z",
          accountIds: ["account-1"],
          error: null,
        });
      }
      if (path.endsWith("/accounts/account-1/reconnect")) {
        return Response.json({
          type: "oauth",
          connectionId: "conn-2",
          authorizationUrl:
            "https://instagram.com/oauth/authorize?state=conn-2",
          expiresAt: "2026-09-12T14:15:00.000Z",
        });
      }
      if (path.endsWith("/accounts/account-1") && init?.method === "DELETE") {
        return Response.json({ success: true });
      }
      return Response.json({
        account: {
          id: "account-1",
          platform: "instagram",
          platformAccountId: "ig-1",
          username: "creator",
          displayName: "Creator",
          avatarUrl: null,
          status: "active",
          lastError: null,
          reconnectable: true,
          connectionType: "oauth",
          supportedPostTypes: { text: true, image: true, video: true },
          createdAt: "2026-09-12T12:00:00.000Z",
        },
      });
    },
  });

  await client.listAccountPlatforms();
  const account = await client.getAccount("account-1");
  const connection = await client.getAccountConnection("conn-1");
  await client.reconnectAccount("account-1", {
    redirectUrl: "https://client.example/callback",
  });
  const disconnected = await client.disconnectAccount("account-1");

  assert.equal(account.account.reconnectable, true);
  assert.equal(connection.status, "connected");
  assert.equal(disconnected.success, true);
  assert.deepEqual(calls, [
    { url: "https://example.test/api/v1/accounts/platforms", method: "GET" },
    { url: "https://example.test/api/v1/accounts/account-1", method: "GET" },
    {
      url: "https://example.test/api/v1/accounts/connections/conn-1",
      method: "GET",
    },
    {
      url: "https://example.test/api/v1/accounts/account-1/reconnect",
      method: "POST",
    },
    {
      url: "https://example.test/api/v1/accounts/account-1",
      method: "DELETE",
    },
  ]);
});

test("account analytics serializes range and refresh query parameters", async () => {
  let requestedUrl;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url) => {
      requestedUrl = String(url);
      return Response.json({
        status: "live",
        account: {
          id: "account-1",
          platform: "instagram",
          username: "creator",
          displayName: "Creator",
          avatarUrl: null,
          status: "active",
        },
        range: { startDate: "2026-08-01", endDate: "2026-08-31" },
        capabilities: {
          accountOverview: true,
          accountTimeSeries: true,
          postMetrics: true,
          accountPostListing: true,
          accountMetricKeys: ["views"],
          postMetricKeys: ["views"],
          accountMetricDefinitions: [],
          postMetricDefinitions: [],
        },
        metrics: [{ key: "views", value: 1234, sourceMetric: "views" }],
        series: [],
        fetchedAt: "2026-08-31T12:00:00.000Z",
        comparisons: {},
        comparisonRange: { startDate: "2026-07-01", endDate: "2026-07-31" },
      });
    },
  });

  const result = await client.getAccountAnalytics("account-1", {
    startDate: "2026-08-01",
    endDate: "2026-08-31",
    refresh: true,
  });

  assert.equal(
    requestedUrl,
    "https://example.test/api/v1/accounts/account-1/analytics?startDate=2026-08-01&endDate=2026-08-31&refresh=true",
  );
  assert.equal(result.metrics[0]?.value, 1234);
});

test("account analytics posts serializes pagination and metric sorting", async () => {
  let requestedUrl;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url) => {
      requestedUrl = String(url);
      return Response.json({
        status: "live",
        account: {
          id: "account-1",
          platform: "youtube",
          username: "creator",
          displayName: "Creator",
          avatarUrl: null,
          status: "active",
        },
        range: { startDate: "2026-08-01", endDate: "2026-08-31" },
        capabilities: {
          accountOverview: true,
          accountTimeSeries: true,
          postMetrics: true,
          accountPostListing: true,
          accountMetricKeys: ["views"],
          postMetricKeys: ["views"],
          accountMetricDefinitions: [],
          postMetricDefinitions: [],
        },
        posts: [],
        pagination: {
          limit: 25,
          postCount: 0,
          hasMore: false,
          nextCursor: null,
        },
      });
    },
  });

  await client.listAccountAnalyticsPosts("account-1", {
    cursor: "25",
    limit: 25,
    sortBy: "views",
    sortDirection: "desc",
  });

  assert.equal(
    requestedUrl,
    "https://example.test/api/v1/accounts/account-1/analytics/posts?cursor=25&limit=25&sortBy=views&sortDirection=desc",
  );
});

test("post analytics supports an explicit provider refresh", async () => {
  let requestedUrl;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url) => {
      requestedUrl = String(url);
      return Response.json({ postId: "post-1", targets: [] });
    },
  });

  const result = await client.getPostAnalytics("post-1", { refresh: true });

  assert.equal(
    requestedUrl,
    "https://example.test/api/v1/posts/post-1/analytics?refresh=true",
  );
  assert.equal(result.postId, "post-1");
});

test("first comment retry and cancel target one post account with an empty body", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      calls.push({ url: String(url), method: init?.method, body: init?.body });
      return Response.json({ success: true });
    },
  });

  const retried = await client.retryFirstComment("post-1", "post_account_1");
  const cancelled = await client.cancelFirstComment("post-1", "post_account_1");

  assert.deepEqual(calls, [
    {
      url: "https://example.test/api/v1/posts/post-1/targets/post_account_1/first-comment/retry",
      method: "POST",
      body: "{}",
    },
    {
      url: "https://example.test/api/v1/posts/post-1/targets/post_account_1/first-comment/cancel",
      method: "POST",
      body: "{}",
    },
  ]);
  assert.equal(retried.success, true);
  assert.equal(cancelled.success, true);
  await assert.rejects(() => client.retryFirstComment("post-1", ""));
});

test("post retry sends only the optional schedule time", async () => {
  let requestedUrl;
  let requestedInit;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      requestedUrl = String(url);
      requestedInit = init;
      return Response.json({
        retry: {
          postId: "post-1",
          status: "scheduled",
          failedTargetCount: 1,
        },
      });
    },
  });

  const result = await client.retryPost("post-1", {
    scheduledAt: "2026-08-31T12:00:00.000Z",
  });

  assert.equal(requestedUrl, "https://example.test/api/v1/posts/post-1/retry");
  assert.equal(requestedInit?.method, "POST");
  assert.deepEqual(JSON.parse(requestedInit?.body), {
    scheduledAt: "2026-08-31T12:00:00.000Z",
  });
  assert.equal(result.retry.failedTargetCount, 1);
});

test("post creation accepts caller-hosted HTTPS media URLs", async () => {
  let body;
  let headers;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      body = JSON.parse(String(init?.body));
      headers = new Headers(init?.headers);
      return Response.json({
        post: {
          id: "post_1",
          profileId: null,
          content: "Launch",
          status: "draft",
          scheduledAt: null,
          createdAt: new Date().toISOString(),
          mediaCount: 1,
          targetCount: 0,
          targets: [],
        },
      });
    },
  });

  await client.createPost(
    {
      content: "Launch",
      media: [
        {
          url: "https://cdn.example.test/launch.jpg",
          altText: "Launch image",
        },
      ],
      targets: [],
      delivery: { mode: "draft" },
    },
    { idempotencyKey: "customer-post-123", requestId: "request-123" },
  );

  assert.deepEqual(body.media, [
    { url: "https://cdn.example.test/launch.jpg", altText: "Launch image" },
  ]);
  assert.equal(headers?.get("idempotency-key"), "customer-post-123");
  assert.equal(headers?.get("x-request-id"), "request-123");
});

test("webhook signatures verify the raw body and reject tampering", () => {
  const rawBody = '{"id":"evt_123"}';
  const timestamp = "1789603200";
  const secret = "whsec_test";
  const signature = `v1=${createHmac("sha256", secret)
    .update(`evt_123.${timestamp}.${rawBody}`)
    .digest("hex")}`;
  const input = {
    rawBody,
    secret,
    eventId: "evt_123",
    timestamp,
    signature,
    now: new Date(1_789_603_200_000),
  };

  assert.equal(verifyWebhookSignature(input), true);
  assert.equal(verifyWebhookSignature({ ...input, rawBody: "{}" }), false);
});

test("post media input requires exactly one of id or url", () => {
  assert.equal(
    postMediaInputSchema.safeParse({ id: "media_123" }).success,
    true,
  );
  assert.equal(
    postMediaInputSchema.safeParse({
      url: "https://cdn.example.test/image.jpg",
    }).success,
    true,
  );
  assert.equal(
    postMediaInputSchema.safeParse({
      id: "media_123",
      url: "https://cdn.example.test/image.jpg",
    }).success,
    false,
  );
  assert.equal(postMediaInputSchema.safeParse({}).success, false);
});

test("uploadMediaFromUrl imports a remote file into managed post2all storage", async () => {
  let requestedUrl;
  let body;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      requestedUrl = String(url);
      body = JSON.parse(String(init?.body));
      return Response.json(
        {
          media: {
            id: "media_1",
            source: "managed",
            type: "image",
            sizeBytes: 123,
            publicUrl: "https://media.example.test/media_1.jpg",
          },
        },
        { status: 201 },
      );
    },
  });

  const response = await client.uploadMediaFromUrl(
    "https://temporary.example.test/file.jpg",
    "launch.jpg",
  );

  assert.equal(
    requestedUrl,
    "https://example.test/api/v1/media/uploads/from-url",
  );
  assert.deepEqual(body, {
    url: "https://temporary.example.test/file.jpg",
    filename: "launch.jpg",
  });
  assert.equal(response.media.id, "media_1");
});

test("publishing options send the Reel audio search and parse the audio lookup", async () => {
  let body;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      body = JSON.parse(String(init?.body));
      return Response.json({
        accounts: [
          {
            accountId: "acc_1",
            platform: "instagram",
            reelAudio: [
              {
                id: "587784541076604",
                title: "Song",
                artist: "Artist",
                imageUrl: null,
                durationMs: 30500,
                previewUrl: null,
              },
            ],
          },
        ],
      });
    },
  });

  const response = await client.getPublishingOptions(["acc_1"], {
    reelAudioSearch: { query: "lofi", audioType: "music" },
  });
  assert.deepEqual(body, {
    accountIds: ["acc_1"],
    reelAudioSearch: { query: "lofi", audioType: "music" },
  });
  assert.equal(response.accounts[0].reelAudio[0].id, "587784541076604");

  await client.getPublishingOptions(["acc_1"]);
  assert.deepEqual(body, { accountIds: ["acc_1"] });
});

test("publishing schema tolerates discovery and lookup keys added by newer APIs", async () => {
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async () =>
      Response.json({
        guide: { workflow: "w", media: "m", accountOptions: "o" },
        accounts: [
          {
            accountId: "acc_1",
            platform: "instagram",
            name: "Instagram",
            capability: {
              postTypes: { text: false, image: true, video: true },
              text: { maxLength: 2200 },
              media: { description: "media" },
              fields: {
                reelAudioId: { type: "text", lookup: "reelAudio" },
                future: { discoveryKey: "futureKey", lookup: "futureLookup" },
              },
            },
            discoveries: ["futureKey"],
            lookups: ["reelAudio", "futureLookup"],
          },
        ],
      }),
  });

  const response = await client.getPublishingSchema(["acc_1"]);
  assert.deepEqual(response.accounts[0].lookups, ["reelAudio", "futureLookup"]);
  assert.equal(
    response.accounts[0].capability.fields.reelAudioId.lookup,
    "reelAudio",
  );
});

function commentAutomationFixture(overrides = {}) {
  return {
    id: "automation-1",
    platform: "instagram",
    status: "on",
    enabled: true,
    pausedReason: null,
    source: "api",
    account: {
      id: "account-1",
      username: "creator",
      displayName: "Creator",
      avatarUrl: null,
      status: "active",
    },
    post: {
      platformPostId: "17890000000000001",
      url: "https://www.instagram.com/p/abc/",
      origin: "instagram",
      publishedAt: "2026-10-01T00:00:00.000Z",
      caption: "Comment GUIDE",
      mediaType: "image",
      thumbnailUrl: null,
      postId: null,
      postAccountId: null,
    },
    settings: {
      instagramCommentHookMatchMode: "keywords",
      instagramCommentHookKeywords: ["guide"],
      instagramCommentHookExcludeKeywords: [],
      instagramCommentHookMatchType: "contains",
      instagramCommentHookReplyMessage: "Here you go",
      instagramCommentHookDmEnabled: true,
      instagramCommentHookPublicReplyEnabled: false,
      instagramCommentHookPublicReplyMessage: null,
    },
    stats: { sent7d: 2, failed7d: 0, skipped7d: 1, lastDeliveryAt: null },
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

test("comment automation methods use the public endpoints", async () => {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(url),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(init.body) : undefined,
        idempotencyKey: headers.get("idempotency-key"),
        profileId: headers.get("x-profile-id"),
      });
      const path = new URL(String(url)).pathname;
      if (path.endsWith("/deliveries")) {
        return Response.json({
          deliveries: [
            {
              id: "delivery-1",
              commentId: "comment-1",
              commenterUsername: "fan",
              commentText: "guide please",
              status: "sent",
              error: null,
              dmSent: true,
              publicReplySent: false,
              publicReplyError: null,
              createdAt: "2026-11-02T00:00:00.000Z",
            },
          ],
          pagination: { hasMore: false, nextCursor: null },
        });
      }
      if (init?.method === "DELETE") return Response.json({ success: true });
      if (init?.method === "POST") {
        return Response.json(
          {
            automation: commentAutomationFixture(),
            warnings: [],
            created: true,
          },
          { status: 201 },
        );
      }
      if (init?.method === "PATCH") {
        return Response.json({
          automation: commentAutomationFixture({
            enabled: false,
            status: "paused",
          }),
          warnings: [],
        });
      }
      if (path.endsWith("/comment-automations")) {
        return Response.json({
          automations: [commentAutomationFixture()],
          pagination: { hasMore: true, nextCursor: "cursor-2" },
        });
      }
      return Response.json({ automation: commentAutomationFixture() });
    },
  }).forProfile("profile-1");

  const list = await client.listCommentAutomations({
    accountId: "account-1",
    enabled: false,
    status: "paused",
    limit: 10,
  });
  const created = await client.createCommentAutomation(
    {
      accountId: "account-1",
      platformPostId: "17890000000000001",
      settings: {
        instagramCommentHookMatchMode: "keywords",
        instagramCommentHookKeywords: ["guide"],
        instagramCommentHookReplyMessage: "Here you go",
      },
    },
    { idempotencyKey: "create-1" },
  );
  const fetched = await client.getCommentAutomation("automation-1");
  const paused = await client.updateCommentAutomation("automation-1", {
    enabled: false,
  });
  const deliveries = await client.listCommentAutomationDeliveries(
    "automation-1",
    { limit: 5 },
  );
  const deleted = await client.deleteCommentAutomation("automation-1");

  assert.deepEqual(
    calls.map(({ url, method }) => [method, url]),
    [
      [
        "GET",
        "https://example.test/api/v1/comment-automations?accountId=account-1&enabled=false&status=paused&limit=10",
      ],
      ["POST", "https://example.test/api/v1/comment-automations"],
      ["GET", "https://example.test/api/v1/comment-automations/automation-1"],
      ["PATCH", "https://example.test/api/v1/comment-automations/automation-1"],
      [
        "GET",
        "https://example.test/api/v1/comment-automations/automation-1/deliveries?limit=5",
      ],
      [
        "DELETE",
        "https://example.test/api/v1/comment-automations/automation-1",
      ],
    ],
  );
  assert.equal(calls[0].profileId, "profile-1");
  assert.equal(calls[1].idempotencyKey, "create-1");
  assert.deepEqual(calls[3].body, { enabled: false });
  assert.equal(list.pagination.nextCursor, "cursor-2");
  assert.equal(created.created, true);
  assert.equal(fetched.automation.post.origin, "instagram");
  assert.equal(paused.automation.status, "paused");
  assert.equal(deliveries.deliveries[0].dmSent, true);
  assert.equal(deleted.success, true);
});

test("comment automation inputs are validated from the generated Instagram fields", async () => {
  let requests = 0;
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async () => {
      requests += 1;
      return Response.json({});
    },
  });

  await assert.rejects(() =>
    client.createCommentAutomation({
      accountId: "account-1",
      platformPostId: "1789",
      settings: { instagramCommentHookMatchType: "regex" },
    }),
  );
  await assert.rejects(() =>
    client.createCommentAutomation({
      accountId: "account-1",
      platformPostId: "1789",
      settings: { instagramCommentHookEnabled: true },
    }),
  );
  await assert.rejects(() =>
    client.createCommentAutomation({
      accountId: "account-1",
      platformPostId: "1789",
      settings: {
        instagramCommentHookKeywords: Array.from(
          { length: 11 },
          (_, i) => `k${i}`,
        ),
      },
    }),
  );
  await assert.rejects(() =>
    client.updateCommentAutomation("automation-1", {}),
  );
  await assert.rejects(() => client.getCommentAutomation(""));
  assert.equal(requests, 0);
});

test("automations on all posts: scope, left-out posts, and older responses", async () => {
  const calls = [];
  const accountAutomation = commentAutomationFixture({
    scope: "account",
    excludedPosts: [
      {
        platformPostId: "17890000000000009",
        url: null,
        caption: null,
        mediaType: null,
        thumbnailUrl: null,
      },
    ],
    post: {
      platformPostId: null,
      url: null,
      origin: "instagram",
      publishedAt: null,
      caption: null,
      mediaType: null,
      thumbnailUrl: null,
      postId: null,
      postAccountId: null,
    },
  });
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      calls.push({
        url: String(url),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(init.body) : undefined,
      });
      if (init?.method === "POST") {
        return Response.json(
          { automation: accountAutomation, warnings: [], created: true },
          { status: 201 },
        );
      }
      if (init?.method === "PATCH") {
        return Response.json({ automation: accountAutomation, warnings: [] });
      }
      // A response from an API that predates scope still parses.
      return Response.json({
        automations: [commentAutomationFixture()],
        pagination: { hasMore: false, nextCursor: null },
      });
    },
  });

  const created = await client.createCommentAutomation({
    accountId: "account-1",
    scope: "account",
    excludedPostIds: ["17890000000000009"],
    settings: { instagramCommentHookKeywords: ["guide"] },
  });
  await client.updateCommentAutomation("automation-1", { excludedPostIds: [] });
  const list = await client.listCommentAutomations({ scope: "account" });

  assert.deepEqual(calls[0].body, {
    accountId: "account-1",
    scope: "account",
    excludedPostIds: ["17890000000000009"],
    settings: { instagramCommentHookKeywords: ["guide"] },
  });
  assert.deepEqual(calls[1].body, { excludedPostIds: [] });
  assert.equal(
    calls[2].url,
    "https://example.test/api/v1/comment-automations?scope=account",
  );
  assert.equal(created.automation.scope, "account");
  assert.equal(created.automation.excludedPosts.length, 1);
  assert.equal(list.automations[0].scope, "post");
  assert.deepEqual(list.automations[0].excludedPosts, []);

  for (const invalid of [
    { accountId: "account-1", settings: {} },
    {
      accountId: "account-1",
      scope: "account",
      platformPostId: "1789",
      settings: {},
    },
    {
      accountId: "account-1",
      platformPostId: "1789",
      excludedPostIds: ["1790"],
      settings: {},
    },
    {
      accountId: "account-1",
      scope: "account",
      excludedPostIds: Array.from({ length: 51 }, (_, i) => `p${i}`),
      settings: {},
    },
  ]) {
    await assert.rejects(() => client.createCommentAutomation(invalid));
  }
  assert.equal(calls.length, 3);
});

function inboxConversationFixture(overrides = {}) {
  return {
    id: "conversation-1",
    platform: "instagram",
    accountId: "account-1",
    account: {
      id: "account-1",
      username: "creator",
      displayName: null,
      avatarUrl: null,
      status: "active",
    },
    participant: {
      id: "igsid-1",
      username: "fan",
      name: null,
      avatarUrl: null,
      followsBusiness: null,
    },
    status: "active",
    unreadCount: 2,
    needsReply: true,
    automationOnly: false,
    lastMessage: {
      text: "Is this in stock?",
      direction: "inbound",
      createdAt: "2026-12-20T10:00:00.000Z",
    },
    messagingWindow: { open: true, expiresAt: "2026-12-21T10:00:00.000Z" },
    canReply: true,
    canArchive: true,
    canMarkRead: true,
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  };
}

function inboxMessageFixture(overrides = {}) {
  return {
    id: "message-1",
    conversationId: "conversation-1",
    accountId: "account-1",
    platformMessageId: "mid-1",
    direction: "outbound",
    source: "app_send",
    status: "sent",
    text: "Yes, it is.",
    attachments: [],
    replyToPlatformMessageId: null,
    story: null,
    quickReplyPayload: null,
    postbackPayload: null,
    reactions: [],
    failureReason: null,
    isUnsupported: false,
    editedAt: null,
    deletedAt: null,
    createdAt: "2026-12-20T10:05:00.000Z",
    ...overrides,
  };
}

function inboxCommentFixture(overrides = {}) {
  return {
    id: "comment-1",
    platform: "instagram",
    kind: "comment",
    accountId: "account-1",
    platformCommentId: "1790",
    parentPlatformCommentId: null,
    author: {
      platformId: "55",
      username: "fan",
      name: null,
      avatarUrl: null,
    },
    text: "Love this",
    likeCount: 1,
    isHidden: false,
    isOwn: false,
    status: "pending",
    handledAt: null,
    post: {
      platformPostId: "1789",
      caption: "New drop",
      url: "https://www.instagram.com/p/ABC/",
      thumbnailUrl: null,
    },
    capabilities: { canReply: true, canHide: true, canDelete: true },
    createdAt: "2026-12-20T09:00:00.000Z",
    ...overrides,
  };
}

function inboxTestClient(respond) {
  const calls = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      const headers = new Headers(init?.headers);
      const call = {
        url: String(url),
        path: new URL(String(url)).pathname.replace("/api/v1", ""),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(init.body) : undefined,
        idempotencyKey: headers.get("idempotency-key"),
        requestId: headers.get("x-request-id"),
        profileId: headers.get("x-profile-id"),
      };
      calls.push(call);
      return respond(call);
    },
  }).forProfile("profile-1");
  return { client, calls };
}

test("inbox conversation methods use the public endpoints", async () => {
  const { client, calls } = inboxTestClient((call) => {
    if (call.path === "/inbox/unread-count") {
      return Response.json({
        data: {
          unreadConversations: 1,
          unreadMessages: 2,
          needsReplyConversations: 1,
          accounts: [
            {
              accountId: "account-1",
              unreadConversations: 1,
              unreadMessages: 2,
              needsReplyConversations: 1,
            },
          ],
        },
      });
    }
    if (call.path === "/inbox/conversations/sync") {
      return Response.json(
        {
          data: {
            accountId: "account-1",
            status: "queued",
            nextAllowedAt: "2026-12-20T10:02:00.000Z",
          },
        },
        { status: 202 },
      );
    }
    if (call.path.endsWith("/messages")) {
      return call.method === "POST"
        ? Response.json({ data: inboxMessageFixture() }, { status: 201 })
        : Response.json({
            data: [
              inboxMessageFixture({
                // Values and fields a newer API may add must not break parsing.
                source: "future_source",
                futureField: true,
              }),
            ],
            pagination: { hasMore: false, nextCursor: null },
          });
    }
    if (call.path === "/inbox/conversations") {
      return Response.json({
        data: [inboxConversationFixture()],
        pagination: { hasMore: true, nextCursor: "cursor-2" },
        meta: {
          failedAccounts: [
            {
              accountId: "account-2",
              code: "ACCOUNT_RECONNECT_REQUIRED",
              error: "Reconnect the account.",
            },
          ],
        },
      });
    }
    return Response.json({
      data: inboxConversationFixture(
        call.method === "PUT" ? { status: call.body.status } : {},
      ),
    });
  });

  const list = await client.listInboxConversations({
    accountId: "account-1",
    platform: "instagram",
    status: "all",
    view: "needs_reply",
    unread: true,
    limit: 10,
  });
  const fetched = await client.getInboxConversation("conversation-1");
  const archived = await client.updateInboxConversation("conversation-1", {
    status: "archived",
  });
  const messages = await client.listInboxMessages("conversation-1", {
    cursor: "c1",
    limit: 5,
  });
  const sent = await client.sendInboxMessage(
    "conversation-1",
    {
      message: "Yes, it is.",
      quickReplies: [{ title: "Thanks", payload: "THANKS" }],
    },
    { idempotencyKey: "send-1", requestId: "req-1" },
  );
  const read = await client.markInboxConversationRead("conversation-1");
  const sync = await client.syncInboxConversations("account-1");
  const unread = await client.getInboxUnreadCount({ accountId: "account-1" });

  assert.deepEqual(
    calls.map(({ url, method }) => [method, url]),
    [
      [
        "GET",
        "https://example.test/api/v1/inbox/conversations?accountId=account-1&platform=instagram&status=all&view=needs_reply&unread=true&limit=10",
      ],
      ["GET", "https://example.test/api/v1/inbox/conversations/conversation-1"],
      ["PUT", "https://example.test/api/v1/inbox/conversations/conversation-1"],
      [
        "GET",
        "https://example.test/api/v1/inbox/conversations/conversation-1/messages?cursor=c1&limit=5",
      ],
      [
        "POST",
        "https://example.test/api/v1/inbox/conversations/conversation-1/messages",
      ],
      [
        "POST",
        "https://example.test/api/v1/inbox/conversations/conversation-1/read",
      ],
      ["POST", "https://example.test/api/v1/inbox/conversations/sync"],
      [
        "GET",
        "https://example.test/api/v1/inbox/unread-count?accountId=account-1",
      ],
    ],
  );
  assert.equal(calls[0].profileId, "profile-1");
  assert.deepEqual(calls[2].body, { status: "archived" });
  assert.deepEqual(calls[4].body, {
    message: "Yes, it is.",
    quickReplies: [{ title: "Thanks", payload: "THANKS" }],
  });
  assert.equal(calls[4].idempotencyKey, "send-1");
  assert.equal(calls[4].requestId, "req-1");
  assert.equal(calls[5].body, undefined);
  assert.equal(calls[5].idempotencyKey, null);
  assert.deepEqual(calls[6].body, { accountId: "account-1" });
  assert.equal(list.pagination.nextCursor, "cursor-2");
  assert.equal(list.meta.failedAccounts[0].accountId, "account-2");
  assert.equal(list.data[0].messagingWindow.open, true);
  assert.equal(fetched.data.participant.username, "fan");
  assert.equal(archived.data.status, "archived");
  assert.equal(messages.data[0].source, "future_source");
  assert.equal(sent.data.status, "sent");
  assert.equal(read.data.id, "conversation-1");
  assert.equal(sync.data.status, "queued");
  assert.equal(unread.data.accounts[0].unreadMessages, 2);
});

test("sendInboxMessage validates input and surfaces MESSAGING_WINDOW_CLOSED", async () => {
  const { client, calls } = inboxTestClient(() =>
    Response.json(
      {
        error: {
          code: "MESSAGING_WINDOW_CLOSED",
          message: "The 24-hour reply window is closed.",
          details: { windowExpiredAt: "2026-12-19T10:00:00.000Z" },
        },
      },
      { status: 422 },
    ),
  );

  await assert.rejects(() => client.sendInboxMessage("", { message: "Hi" }));
  await assert.rejects(() =>
    client.sendInboxMessage("conversation-1", { message: "  " }),
  );
  await assert.rejects(() =>
    client.sendInboxMessage("conversation-1", {
      message: "Pick one",
      buttons: [{ type: "url", title: "Shop", url: "https://example.com" }],
      quickReplies: [{ title: "Yes", payload: "YES" }],
    }),
  );
  await assert.rejects(() =>
    client.sendInboxMessage("conversation-1", {
      message: "Shop",
      buttons: [{ type: "url", title: "Shop", url: "http://example.com" }],
    }),
  );
  assert.equal(calls.length, 0);

  await assert.rejects(
    () => client.sendInboxMessage("conversation-1", { message: "Hi" }),
    (error) => {
      assert.ok(error instanceof Post2allApiError);
      assert.equal(error.code, "MESSAGING_WINDOW_CLOSED");
      assert.equal(error.status, 422);
      assert.equal(messagingWindowExpiredAt(error), "2026-12-19T10:00:00.000Z");
      return true;
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(messagingWindowExpiredAt(new Error("other")), undefined);
});

test("inbox comment methods use the public endpoints", async () => {
  const { client, calls } = inboxTestClient((call) => {
    if (call.path === "/inbox/comments/posts") {
      return Response.json({
        data: [
          {
            accountId: "account-1",
            platform: "instagram",
            platformPostId: "1789",
            caption: "New drop",
            url: null,
            thumbnailUrl: null,
            commentCount: 4,
            pendingCount: 3,
            lastCommentAt: "2026-12-20T09:00:00.000Z",
          },
        ],
        pagination: { hasMore: false, nextCursor: null },
        meta: { failedAccounts: [] },
      });
    }
    if (call.path === "/inbox/comments/summary") {
      return Response.json({
        data: {
          totalPending: 3,
          accounts: [
            {
              accountId: "account-1",
              platform: "instagram",
              username: "creator",
              pending: 3,
              lastSyncedAt: null,
              syncError: { code: "PROVIDER_ERROR", error: "Try again later." },
            },
          ],
        },
      });
    }
    if (call.path === "/inbox/comments/sync") {
      return Response.json({
        data: {
          accountId: "account-1",
          postsChecked: 5,
          commentsSeen: 12,
          newComments: 2,
          syncedAt: "2026-12-20T10:00:00.000Z",
        },
      });
    }
    if (call.path === "/inbox/comments/handled") {
      return Response.json({ data: { ids: ["comment-1"], count: 1 } });
    }
    if (call.path === "/inbox/comments") {
      return Response.json({
        data: [inboxCommentFixture()],
        pagination: { hasMore: true, nextCursor: "cursor-2" },
        meta: {
          failedAccounts: [
            {
              accountId: "account-2",
              code: "MISSING_PERMISSION",
              error: "Reconnect with comment permissions.",
            },
          ],
        },
      });
    }
    if (call.path.endsWith("/reply")) {
      return Response.json(
        {
          data: {
            comment: inboxCommentFixture({ status: "handled" }),
            reply: inboxCommentFixture({ id: "comment-2", isOwn: true }),
          },
        },
        { status: 201 },
      );
    }
    if (call.path.endsWith("/hide")) {
      return Response.json({
        data: inboxCommentFixture({ isHidden: call.method === "POST" }),
      });
    }
    if (call.path.endsWith("/handled")) {
      return Response.json({
        data: inboxCommentFixture({
          status: call.body.handled ? "handled" : "pending",
        }),
      });
    }
    return Response.json({ success: true });
  });

  const list = await client.listInboxComments({
    platform: "facebook",
    status: "all",
    postId: "1789",
    includeOwn: true,
    hidden: false,
    limit: 20,
  });
  const posts = await client.listInboxCommentPosts({ status: "pending" });
  const summary = await client.getInboxCommentSummary({
    accountId: "account-1",
  });
  const reply = await client.replyToInboxComment(
    "comment-1",
    { message: "Thank you!" },
    { idempotencyKey: "reply-1" },
  );
  const hidden = await client.hideInboxComment("comment-1");
  const shown = await client.unhideInboxComment("comment-1");
  const handled = await client.setInboxCommentHandled("comment-1", true);
  const postHandled = await client.setInboxPostCommentsHandled({
    postId: "1789",
    handled: true,
  });
  const deleted = await client.deleteInboxComment("comment-1");
  const sync = await client.syncInboxComments("account-1");

  assert.deepEqual(
    calls.map(({ url, method }) => [method, url]),
    [
      [
        "GET",
        "https://example.test/api/v1/inbox/comments?platform=facebook&status=all&postId=1789&includeOwn=true&hidden=false&limit=20",
      ],
      [
        "GET",
        "https://example.test/api/v1/inbox/comments/posts?status=pending",
      ],
      [
        "GET",
        "https://example.test/api/v1/inbox/comments/summary?accountId=account-1",
      ],
      ["POST", "https://example.test/api/v1/inbox/comments/comment-1/reply"],
      ["POST", "https://example.test/api/v1/inbox/comments/comment-1/hide"],
      ["DELETE", "https://example.test/api/v1/inbox/comments/comment-1/hide"],
      ["POST", "https://example.test/api/v1/inbox/comments/comment-1/handled"],
      ["POST", "https://example.test/api/v1/inbox/comments/handled"],
      ["DELETE", "https://example.test/api/v1/inbox/comments/comment-1"],
      ["POST", "https://example.test/api/v1/inbox/comments/sync"],
    ],
  );
  assert.equal(calls[0].profileId, "profile-1");
  assert.deepEqual(calls[3].body, { message: "Thank you!" });
  assert.equal(calls[3].idempotencyKey, "reply-1");
  assert.equal(calls[4].body, undefined);
  assert.deepEqual(calls[6].body, { handled: true });
  assert.deepEqual(calls[7].body, { postId: "1789", handled: true });
  assert.deepEqual(calls[9].body, { accountId: "account-1" });
  assert.equal(list.data[0].capabilities.canReply, true);
  assert.equal(list.meta.failedAccounts[0].code, "MISSING_PERMISSION");
  assert.equal(posts.data[0].pendingCount, 3);
  assert.equal(summary.data.accounts[0].syncError.code, "PROVIDER_ERROR");
  assert.equal(reply.data.reply.id, "comment-2");
  assert.equal(hidden.data.isHidden, true);
  assert.equal(shown.data.isHidden, false);
  assert.equal(handled.data.status, "handled");
  assert.deepEqual(postHandled.data, { ids: ["comment-1"], count: 1 });
  assert.equal(deleted.success, true);
  assert.equal(sync.data.newComments, 2);
});

test("comment inputs are validated and ACTION_NOT_SUPPORTED is surfaced", async () => {
  const { client, calls } = inboxTestClient(() =>
    Response.json(
      {
        error: {
          code: "ACTION_NOT_SUPPORTED",
          message: "This comment cannot be hidden.",
        },
      },
      { status: 422 },
    ),
  );

  await assert.rejects(() =>
    client.replyToInboxComment("comment-1", { message: "" }),
  );
  await assert.rejects(() => client.deleteInboxComment(""));
  await assert.rejects(() =>
    client.setInboxPostCommentsHandled({ postId: "1789", handled: false }),
  );
  await assert.rejects(() => client.listInboxComments({ platform: "threads" }));
  await assert.rejects(() => client.syncInboxComments(""));
  assert.equal(calls.length, 0);

  await assert.rejects(
    () => client.hideInboxComment("comment-1"),
    (error) => error.code === "ACTION_NOT_SUPPORTED" && error.status === 422,
  );
});

test("webhook event types include inbox events with typed data", () => {
  for (const type of ["message.received", "message.sent", "comment.received"]) {
    assert.ok(WEBHOOK_EVENT_TYPES.includes(type));
  }
  const envelope = webhookEventEnvelopeSchema.parse({
    id: "evt_1",
    type: "message.received",
    apiVersion: "2026-09-01",
    createdAt: "2026-12-20T10:00:00.000Z",
    organizationId: "org_1",
    profileId: null,
    data: {
      messageId: "message-1",
      conversationId: "conversation-1",
      accountId: "account-1",
      platform: "bluesky",
      platformMessageId: null,
      direction: "inbound",
      source: "webhook",
      participant: { id: "did:plc:1", username: "fan", name: null },
      text: "Hello",
      attachments: [{ type: "image", url: "https://cdn.example/a.jpg" }],
      postbackPayload: null,
      quickReplyPayload: null,
      createdAt: "2026-12-20T10:00:00.000Z",
    },
  });
  const message = messageWebhookDataSchema.parse(envelope.data);
  assert.equal(message.platform, "bluesky");
  assert.equal(message.attachments[0].type, "image");

  const comment = commentReceivedWebhookDataSchema.parse({
    comment: inboxCommentFixture(),
  });
  assert.equal(comment.comment.author.username, "fan");
});

test("comment automation tap first and followers only: inputs, responses, older APIs", async () => {
  const bodies = [];
  const unlock = {
    state: "awaiting_follow",
    tapped: true,
    linkSent: false,
    followGateResult: "failed",
    error: null,
  };
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (url, init) => {
      if (init?.body) bodies.push(JSON.parse(init.body));
      if (String(url).includes("/deliveries")) {
        const delivery = {
          id: "delivery-1",
          commentId: "comment-1",
          commenterUsername: "fan",
          commentText: "guide",
          status: "sent",
          error: null,
          dmSent: false,
          publicReplySent: false,
          publicReplyError: null,
          createdAt: "2026-12-24T00:00:00.000Z",
        };
        return Response.json({
          deliveries: [{ ...delivery, unlock }, delivery],
          pagination: { hasMore: false, nextCursor: null },
        });
      }
      if (init?.method === "PATCH") {
        // An API from before these settings existed.
        return Response.json({
          automation: commentAutomationFixture(),
          warnings: [],
        });
      }
      const fixture = commentAutomationFixture();
      return Response.json(
        {
          automation: {
            ...fixture,
            settings: {
              ...fixture.settings,
              instagramCommentHookDeliveryMode: "tap_to_unlock",
              instagramCommentHookOpeningMessage: null,
              instagramCommentHookOpeningButtonLabel: null,
              instagramCommentHookFollowGateEnabled: true,
              instagramCommentHookFollowGateMode: "strict",
              instagramCommentHookNotFollowingMessage: "Follow first",
              instagramCommentHookRetryButtonLabel: null,
              instagramCommentHookLinkUrl: "https://example.com/guide",
              instagramCommentHookLinkButtonLabel: null,
            },
            stats: {
              ...fixture.stats,
              tapped7d: 5,
              unlocked7d: 3,
              followGatePassed7d: 3,
              followGateFailed7d: 2,
            },
          },
          warnings: [],
          created: true,
        },
        { status: 201 },
      );
    },
  });

  const settings = {
    instagramCommentHookKeywords: ["guide"],
    instagramCommentHookReplyMessage: "Here you go",
    instagramCommentHookFollowGateEnabled: true,
    instagramCommentHookFollowGateMode: "strict",
    instagramCommentHookNotFollowingMessage: "Follow first",
    instagramCommentHookLinkUrl: "https://example.com/guide",
  };
  const created = await client.createCommentAutomation({
    accountId: "account-1",
    platformPostId: "17890000000000001",
    settings,
  });
  assert.deepEqual(bodies[0].settings, settings);
  assert.equal(
    created.automation.settings.instagramCommentHookDeliveryMode,
    "tap_to_unlock",
  );
  assert.equal(
    created.automation.settings.instagramCommentHookOpeningMessage,
    null,
  );
  assert.equal(created.automation.stats.followGateFailed7d, 2);

  const older = await client.updateCommentAutomation("automation-1", {
    settings: {
      instagramCommentHookDeliveryMode: "tap_to_unlock",
      instagramCommentHookOpeningButtonLabel: "Send it",
    },
  });
  assert.deepEqual(bodies[1].settings, {
    instagramCommentHookDeliveryMode: "tap_to_unlock",
    instagramCommentHookOpeningButtonLabel: "Send it",
  });
  assert.equal(
    older.automation.settings.instagramCommentHookDeliveryMode,
    "direct",
  );
  assert.equal(
    older.automation.settings.instagramCommentHookFollowGateEnabled,
    false,
  );
  assert.equal(older.automation.settings.instagramCommentHookLinkUrl, null);
  assert.equal(older.automation.stats.tapped7d, 0);

  const { deliveries } =
    await client.listCommentAutomationDeliveries("automation-1");
  assert.deepEqual(deliveries[0].unlock, unlock);
  assert.equal(deliveries[1].unlock, null);

  for (const invalid of [
    { instagramCommentHookDeliveryMode: "later" },
    { instagramCommentHookFollowGateMode: "loose" },
    { instagramCommentHookOpeningButtonLabel: "x".repeat(21) },
    { instagramCommentHookOpeningMessage: "x".repeat(641) },
    { instagramCommentHookLinkUrl: "not a url" },
  ]) {
    await assert.rejects(() =>
      client.updateCommentAutomation("automation-1", { settings: invalid }),
    );
  }
  assert.equal(bodies.length, 2);

  // The same fields are accepted on Instagram post target settings.
  assert.equal(
    instagramSettingsSchema.safeParse({
      instagramCommentHookEnabled: true,
      instagramCommentHookFollowGateEnabled: true,
      instagramCommentHookLinkUrl: "https://example.com/guide",
    }).success,
    true,
  );
});

test("comment automation settings send null to clear the link and texts", async () => {
  const requests = [];
  const client = new Post2allClient({
    apiKey: "amp_test",
    baseUrl: "https://example.test/api/v1",
    fetchImplementation: async (_url, init) => {
      requests.push({ method: init?.method, body: JSON.parse(init.body) });
      return Response.json({
        automation: commentAutomationFixture(),
        warnings: [],
      });
    },
  });

  await client.updateCommentAutomation("automation-1", {
    settings: {
      instagramCommentHookLinkUrl: null,
      instagramCommentHookOpeningMessage: null,
      instagramCommentHookOpeningButtonLabel: "  ",
      instagramCommentHookNotFollowingMessage: "",
      instagramCommentHookRetryButtonLabel: "Done",
    },
  });
  assert.equal(requests[0].method, "PATCH");
  assert.deepEqual(requests[0].body, {
    settings: {
      instagramCommentHookLinkUrl: null,
      instagramCommentHookOpeningMessage: null,
      instagramCommentHookOpeningButtonLabel: null,
      instagramCommentHookNotFollowingMessage: null,
      instagramCommentHookRetryButtonLabel: "Done",
    },
  });

  // Other fields still refuse null.
  for (const invalid of [
    { instagramCommentHookReplyMessage: null },
    { instagramCommentHookDeliveryMode: null },
    { instagramCommentHookFollowGateEnabled: null },
  ]) {
    await assert.rejects(() =>
      client.updateCommentAutomation("automation-1", { settings: invalid }),
    );
  }
  assert.equal(requests.length, 1);
});
