import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const execFileAsync = promisify(execFile);
const cwd = new URL("..", import.meta.url);

const conversation = {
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
};

const message = {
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
};

const comment = {
  id: "comment-1",
  platform: "instagram",
  kind: "comment",
  accountId: "account-1",
  platformCommentId: "1790",
  parentPlatformCommentId: null,
  author: { platformId: "55", username: "fan", name: null, avatarUrl: null },
  text: "Love this",
  likeCount: 1,
  isHidden: false,
  isOwn: false,
  status: "pending",
  handledAt: null,
  post: {
    platformPostId: "1789",
    caption: "New drop",
    url: null,
    thumbnailUrl: null,
  },
  capabilities: { canReply: true, canHide: true, canDelete: true },
  createdAt: "2026-12-20T09:00:00.000Z",
};

const page = { hasMore: false, nextCursor: null };
const meta = { failedAccounts: [] };

function respond(method, path) {
  const route = path.replace("/api/v1/inbox", "");
  if (route === "/unread-count") {
    return {
      data: {
        unreadConversations: 1,
        unreadMessages: 2,
        needsReplyConversations: 1,
        accounts: [],
      },
    };
  }
  if (route === "/conversations") {
    return { data: [conversation], pagination: page, meta };
  }
  if (route === "/conversations/sync") {
    return {
      status: 202,
      data: {
        accountId: "account-1",
        status: "queued",
        nextAllowedAt: "2026-12-20T10:02:00.000Z",
      },
    };
  }
  if (route === "/conversations/closed/messages" && method === "POST") {
    return {
      status: 422,
      error: {
        code: "MESSAGING_WINDOW_CLOSED",
        message: "The 24-hour reply window is closed.",
        details: { windowExpiredAt: "2026-12-19T10:00:00.000Z" },
      },
    };
  }
  if (route.endsWith("/messages")) {
    return method === "POST"
      ? { status: 201, data: message }
      : { data: [message], pagination: page };
  }
  if (route.startsWith("/conversations/")) return { data: conversation };
  if (route === "/comments") {
    return { data: [comment], pagination: page, meta };
  }
  if (route === "/comments/posts") {
    return { data: [], pagination: page, meta };
  }
  if (route === "/comments/summary") {
    return { data: { totalPending: 0, accounts: [] } };
  }
  if (route === "/comments/handled") {
    return { data: { ids: ["comment-1"], count: 1 } };
  }
  if (route === "/comments/sync") {
    return {
      data: {
        accountId: "account-1",
        postsChecked: 1,
        commentsSeen: 1,
        newComments: 0,
        syncedAt: "2026-12-20T10:00:00.000Z",
      },
    };
  }
  if (route.endsWith("/reply")) {
    return { status: 201, data: { comment, reply: comment } };
  }
  if (method === "DELETE" && !route.endsWith("/hide")) return { success: true };
  return { data: comment };
}

async function withStubApi(run) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, "http://localhost");
    requests.push({
      method: req.method,
      url,
      route: url.pathname.replace("/api/v1", ""),
      body: body ? JSON.parse(body) : undefined,
      idempotencyKey: req.headers["idempotency-key"],
      profileId: req.headers["x-profile-id"],
    });
    const { status, ...payload } = respond(req.method, url.pathname);
    res.statusCode = status ?? 200;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(payload));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}/api/v1`, requests);
  } finally {
    server.close();
  }
}

async function cli(baseUrl, args) {
  const home = await mkdtemp(join(tmpdir(), "post2all-cli-"));
  return execFileAsync(
    process.execPath,
    ["dist/index.js", "--base-url", baseUrl, ...args],
    {
      cwd,
      env: { ...process.env, HOME: home, POST2ALL_API_KEY: "amp_test" },
    },
  );
}

test("inbox help exposes the conversation and comment commands", async () => {
  const help = async (...args) =>
    (
      await execFileAsync(
        process.execPath,
        ["dist/index.js", "inbox", ...args, "--help"],
        { cwd },
      )
    ).stdout;
  const top = await help();
  for (const command of ["unread", "conversations", "comments"]) {
    assert.match(top, new RegExp(`\\b${command}\\b`));
  }
  const conversations = await help("conversations");
  for (const command of [
    "list",
    "get",
    "messages",
    "send",
    "read",
    "archive",
    "unarchive",
    "sync",
  ]) {
    assert.match(conversations, new RegExp(`\\b${command}\\b`));
  }
  const comments = await help("comments");
  for (const command of [
    "list",
    "posts",
    "summary",
    "reply",
    "hide",
    "unhide",
    "handled",
    "handled-post",
    "delete",
    "sync",
  ]) {
    assert.match(comments, new RegExp(`\\b${command}\\b`));
  }
});

test("inbox conversation commands call the public endpoints", async () => {
  await withStubApi(async (baseUrl, requests) => {
    const list = await cli(baseUrl, [
      "--profile-id",
      "profile-1",
      "inbox",
      "conversations",
      "list",
      "--account",
      "account-1",
      "--view",
      "needs_reply",
      "--unread",
      "--limit",
      "10",
      "--json",
    ]);
    assert.equal(JSON.parse(list.stdout).data[0].id, "conversation-1");
    await cli(baseUrl, ["inbox", "conversations", "get", "conversation-1"]);
    await cli(baseUrl, [
      "inbox",
      "conversations",
      "messages",
      "conversation-1",
      "--limit",
      "5",
    ]);
    const sent = await cli(baseUrl, [
      "inbox",
      "conversations",
      "send",
      "conversation-1",
      "--message",
      "Yes, it is.",
      "--quick-replies",
      '[{"title":"Thanks","payload":"THANKS"}]',
      "--idempotency-key",
      "send-1",
    ]);
    assert.match(sent.stdout, /Message message-1: sent\./);
    await cli(baseUrl, ["inbox", "conversations", "read", "conversation-1"]);
    await cli(baseUrl, ["inbox", "conversations", "archive", "conversation-1"]);
    await cli(baseUrl, [
      "inbox",
      "conversations",
      "unarchive",
      "conversation-1",
    ]);
    await cli(baseUrl, [
      "inbox",
      "conversations",
      "sync",
      "--account",
      "account-1",
    ]);
    const unread = await cli(baseUrl, ["inbox", "unread"]);
    assert.match(unread.stdout, /needs reply: 1/);

    assert.deepEqual(
      requests.map(({ method, route }) => [method, route]),
      [
        ["GET", "/inbox/conversations"],
        ["GET", "/inbox/conversations/conversation-1"],
        ["GET", "/inbox/conversations/conversation-1/messages"],
        ["POST", "/inbox/conversations/conversation-1/messages"],
        ["POST", "/inbox/conversations/conversation-1/read"],
        ["PUT", "/inbox/conversations/conversation-1"],
        ["PUT", "/inbox/conversations/conversation-1"],
        ["POST", "/inbox/conversations/sync"],
        ["GET", "/inbox/unread-count"],
      ],
    );
    assert.equal(
      requests[0].url.search,
      "?accountId=account-1&view=needs_reply&unread=true&limit=10",
    );
    assert.equal(requests[0].profileId, "profile-1");
    assert.equal(requests[2].url.search, "?limit=5");
    assert.deepEqual(requests[3].body, {
      message: "Yes, it is.",
      quickReplies: [{ title: "Thanks", payload: "THANKS" }],
    });
    assert.equal(requests[3].idempotencyKey, "send-1");
    assert.deepEqual(requests[5].body, { status: "archived" });
    assert.deepEqual(requests[6].body, { status: "active" });
    assert.deepEqual(requests[7].body, { accountId: "account-1" });
  });
});

test("inbox conversations send reports a closed reply window and bad flags", async () => {
  await withStubApi(async (baseUrl, requests) => {
    await assert.rejects(
      () =>
        cli(baseUrl, [
          "inbox",
          "conversations",
          "send",
          "closed",
          "--message",
          "Hi",
        ]),
      (error) => {
        assert.match(error.stderr, /MESSAGING_WINDOW_CLOSED, 422/);
        assert.match(error.stderr, /2026-12-19T10:00:00\.000Z/);
        return true;
      },
    );
    assert.equal(requests.length, 1);
    await assert.rejects(() =>
      cli(baseUrl, [
        "inbox",
        "conversations",
        "send",
        "conversation-1",
        "--message",
        "Hi",
        "--buttons",
        "not json",
      ]),
    );
    await assert.rejects(() =>
      cli(baseUrl, ["inbox", "conversations", "list", "--unread", "--read"]),
    );
    assert.equal(requests.length, 1);
  });
});

test("inbox comment commands call the public endpoints", async () => {
  await withStubApi(async (baseUrl, requests) => {
    await cli(baseUrl, [
      "inbox",
      "comments",
      "list",
      "--platform",
      "facebook",
      "--status",
      "all",
      "--post-id",
      "1789",
      "--include-own",
      "--visible",
    ]);
    await cli(baseUrl, ["inbox", "comments", "posts", "--status", "pending"]);
    await cli(baseUrl, ["inbox", "comments", "summary", "--json"]);
    await cli(baseUrl, [
      "inbox",
      "comments",
      "reply",
      "comment-1",
      "--message",
      "Thank you!",
      "--idempotency-key",
      "reply-1",
    ]);
    await cli(baseUrl, ["inbox", "comments", "hide", "comment-1"]);
    await cli(baseUrl, ["inbox", "comments", "unhide", "comment-1"]);
    await cli(baseUrl, ["inbox", "comments", "handled", "comment-1"]);
    await cli(baseUrl, ["inbox", "comments", "handled", "comment-1", "--undo"]);
    const all = await cli(baseUrl, [
      "inbox",
      "comments",
      "handled-post",
      "--post-id",
      "1789",
    ]);
    assert.match(all.stdout, /--undo --ids comment-1/);
    await cli(baseUrl, [
      "inbox",
      "comments",
      "handled-post",
      "--post-id",
      "1789",
      "--undo",
      "--ids",
      "comment-1,comment-2",
    ]);
    await cli(baseUrl, ["inbox", "comments", "delete", "comment-1"]);
    await cli(baseUrl, ["inbox", "comments", "sync", "--account", "account-1"]);

    assert.deepEqual(
      requests.map(({ method, route }) => [method, route]),
      [
        ["GET", "/inbox/comments"],
        ["GET", "/inbox/comments/posts"],
        ["GET", "/inbox/comments/summary"],
        ["POST", "/inbox/comments/comment-1/reply"],
        ["POST", "/inbox/comments/comment-1/hide"],
        ["DELETE", "/inbox/comments/comment-1/hide"],
        ["POST", "/inbox/comments/comment-1/handled"],
        ["POST", "/inbox/comments/comment-1/handled"],
        ["POST", "/inbox/comments/handled"],
        ["POST", "/inbox/comments/handled"],
        ["DELETE", "/inbox/comments/comment-1"],
        ["POST", "/inbox/comments/sync"],
      ],
    );
    assert.equal(
      requests[0].url.search,
      "?platform=facebook&status=all&postId=1789&includeOwn=true&hidden=false",
    );
    assert.deepEqual(requests[3].body, { message: "Thank you!" });
    assert.equal(requests[3].idempotencyKey, "reply-1");
    assert.deepEqual(requests[6].body, { handled: true });
    assert.deepEqual(requests[7].body, { handled: false });
    assert.deepEqual(requests[8].body, { postId: "1789", handled: true });
    assert.deepEqual(requests[9].body, {
      postId: "1789",
      handled: false,
      ids: ["comment-1", "comment-2"],
    });
    assert.deepEqual(requests[11].body, { accountId: "account-1" });

    await assert.rejects(() =>
      cli(baseUrl, [
        "inbox",
        "comments",
        "handled-post",
        "--post-id",
        "1789",
        "--undo",
      ]),
    );
    assert.equal(requests.length, 12);
  });
});
