import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  Post2allClient,
  postMediaInputSchema,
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
