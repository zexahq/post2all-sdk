#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  ANALYTICS_LIMITS,
  Post2allApiError,
  Post2allClient,
  analyticsSortBySchema,
  commentAutomationScopeSchema,
  commentAutomationStatusSchema,
  type CommentAutomation,
  type CommentAutomationSettingsInput,
  instagramConnectionMethodSchema,
  platformSchema,
  postMediaInputSchema,
  postTargetsSchema,
  reelAudioTypeSchema,
  type AccountAnalyticsInput,
  type AccountAnalyticsPostsInput,
  type ApiErrorBody,
  type CreatePostInput,
  type Delivery,
  type PostTarget,
  type Platform,
  type ReelAudioSearch,
  type UpdatePostInput,
  type RetryPostInput,
} from "@post2all/sdk";
import { Command } from "commander";

const defaultBaseUrl =
  process.env.POST2ALL_API_URL ??
  process.env.POST2ALL_BASE_URL ??
  "https://app.post2all.com/api/v1";
const CLI_PACKAGE_NAME = "@post2all/cli";
const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const UPDATE_CHECK_TIMEOUT_MS = 750;
const CLI_VERSION = (() => {
  try {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { version?: unknown };
    return typeof manifest.version === "string" ? manifest.version : "unknown";
  } catch {
    return "unknown";
  }
})();

type CliConfig = {
  apiKey?: string;
  baseUrl?: string;
};

type CliUpdateCache = {
  checkedAt?: number;
  latestVersion?: string;
  notifiedAt?: number;
  notifiedVersion?: string;
};

type RootOptions = {
  apiKey?: string;
  baseUrl?: string;
  profileId?: string;
};

type DeliveryMode = "draft" | "now" | "scheduled";
type LegacyStatus = "draft" | "scheduled" | "publish_now";

type DeliveryOptions = {
  delivery?: DeliveryMode;
  status?: LegacyStatus;
  scheduledAt?: string;
};

type PostCreateOptions = DeliveryOptions & {
  content?: string;
  targets?: string;
  media?: string;
  mediaIds?: string;
  json?: boolean;
};

type PostsOptions = {
  page?: string;
  limit?: string;
  status?:
    | "draft"
    | "scheduled"
    | "publishing"
    | "published"
    | "completed"
    | "partially_failed"
    | "failed";
  json?: boolean;
};

type PostUpdateOptions = DeliveryOptions & {
  content?: string;
  targets?: string;
  media?: string;
  mediaIds?: string;
  json?: boolean;
};

type AnalyticsOptions = {
  startDate?: string;
  endDate?: string;
  refresh?: boolean;
  json?: boolean;
};

type AccountAnalyticsPostsOptions = AnalyticsOptions & {
  cursor?: string;
  limit?: string;
  sortBy?: AccountAnalyticsPostsInput["sortBy"];
  sortDirection?: AccountAnalyticsPostsInput["sortDirection"];
};

type PostAnalyticsOptions = {
  refresh?: boolean;
  json?: boolean;
};

type AccountConnectionOptions = {
  redirectUrl?: string;
  handle?: string;
  connectionMethod?: string;
  apiKey?: string;
  profileHandle?: string;
  json?: boolean;
};

type AutomationSettingsOptions = {
  keyword?: string[];
  matchMode?: string;
  matchType?: string;
  exclude?: string[];
  dm?: string | boolean;
  publicReply?: string | boolean;
};
type AutomationCreateOptions = AutomationSettingsOptions & {
  account: string;
  postId?: string;
  postUrl?: string;
  allPosts?: boolean;
  excludePost?: string[];
  idempotencyKey?: string;
  json?: boolean;
};
type AutomationUpdateOptions = AutomationSettingsOptions & {
  enable?: boolean;
  disable?: boolean;
  excludePost?: string[];
  excludedPosts?: boolean;
  json?: boolean;
};
type AutomationListOptions = {
  account?: string;
  enabled?: boolean;
  disabled?: boolean;
  status?: string;
  scope?: string;
  cursor?: string;
  limit?: string;
  json?: boolean;
};
type ProfileListOptions = {
  externalId?: string;
  json?: boolean;
};

type ProfileCreateOptions = {
  externalId?: string;
  json?: boolean;
};

type ProfileUpdateOptions = {
  name?: string;
  externalId?: string;
  clearExternalId?: boolean;
  json?: boolean;
};

type AccountProfileOptions = {
  clear?: boolean;
  json?: boolean;
};

function resolveConfigPath(): string {
  const home = process.env.HOME;
  if (!home) {
    throw new Error("HOME environment variable is required");
  }

  return join(home, ".config", "post2all", "config.json");
}

function resolveUpdateCachePath(): string {
  return join(dirname(resolveConfigPath()), "update-check.json");
}

function parseVersion(value: string): [number, number, number] | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const active = parseVersion(current);
  if (!next || !active) return false;

  for (let index = 0; index < 3; index += 1) {
    if (next[index]! > active[index]!) return true;
    if (next[index]! < active[index]!) return false;
  }
  return false;
}

async function loadUpdateCache(): Promise<CliUpdateCache> {
  try {
    return JSON.parse(
      await readFile(resolveUpdateCachePath(), "utf8"),
    ) as CliUpdateCache;
  } catch {
    return {};
  }
}

async function saveUpdateCache(cache: CliUpdateCache): Promise<void> {
  try {
    const path = resolveUpdateCachePath();
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(cache, null, 2), "utf8");
  } catch {
    // Update checks must never affect CLI commands.
  }
}

async function fetchLatestCliVersion(): Promise<string | undefined> {
  try {
    const response = await fetch(
      `https://registry.npmjs.org/${encodeURIComponent(CLI_PACKAGE_NAME)}/latest`,
      { signal: AbortSignal.timeout(UPDATE_CHECK_TIMEOUT_MS) },
    );
    if (!response.ok) return undefined;
    const body = (await response.json()) as { version?: unknown };
    return typeof body.version === "string" ? body.version : undefined;
  } catch {
    return undefined;
  }
}

async function maybeNotifyCliUpdate(): Promise<void> {
  if (
    CLI_VERSION === "unknown" ||
    !process.stderr.isTTY ||
    process.env.CI ||
    process.env.POST2ALL_DISABLE_UPDATE_CHECK === "1" ||
    process.argv.includes("--json") ||
    process.argv.includes("--help") ||
    process.argv.includes("-h") ||
    process.argv.includes("--version") ||
    process.argv.includes("-V")
  ) {
    return;
  }

  const now = Date.now();
  const cache = await loadUpdateCache();
  let latestVersion = cache.latestVersion;
  let cacheChanged = false;

  if (!cache.checkedAt || now - cache.checkedAt >= UPDATE_CHECK_INTERVAL_MS) {
    latestVersion = (await fetchLatestCliVersion()) ?? latestVersion;
    cache.checkedAt = now;
    cache.latestVersion = latestVersion;
    cacheChanged = true;
  }

  if (
    latestVersion &&
    isNewerVersion(latestVersion, CLI_VERSION) &&
    (cache.notifiedVersion !== latestVersion ||
      !cache.notifiedAt ||
      now - cache.notifiedAt >= UPDATE_CHECK_INTERVAL_MS)
  ) {
    console.error(
      `\nUpdate available: post2all CLI ${CLI_VERSION} → ${latestVersion}\nRun: npm install -g @post2all/cli@latest`,
    );
    cache.notifiedVersion = latestVersion;
    cache.notifiedAt = now;
    cacheChanged = true;
  }

  if (cacheChanged) await saveUpdateCache(cache);
}

async function loadConfig(): Promise<CliConfig> {
  const path = resolveConfigPath();

  try {
    const content = await readFile(path, "utf8");
    return JSON.parse(content) as CliConfig;
  } catch {
    return {};
  }
}

async function saveConfig(config: CliConfig): Promise<void> {
  const path = resolveConfigPath();
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(config, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
  // writeFile's mode only applies when the file is created; tighten existing
  // files too. chmod is best-effort (it is a no-op/unsupported on Windows).
  try {
    await chmod(path, 0o600);
  } catch {
    // Ignore platforms or filesystems that do not support POSIX permissions.
  }
}

async function readApiKeyFromStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    process.stderr.write("Enter post2all API key: ");
    const { createInterface } = await import("node:readline");
    const rl = createInterface({ input: process.stdin, terminal: false });
    try {
      const line = await new Promise<string>((resolve) => {
        rl.once("line", resolve);
        rl.once("close", () => resolve(""));
      });
      return line.trim();
    } finally {
      rl.close();
    }
  }

  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

async function createClient(rootOptions: RootOptions): Promise<Post2allClient> {
  const config = await loadConfig();
  const apiKey =
    rootOptions.apiKey ?? process.env.POST2ALL_API_KEY ?? config.apiKey;

  if (!apiKey) {
    throw new Error(
      "Missing API key. Use --api-key, set POST2ALL_API_KEY, or run `post2all config set-key` (reads the key from stdin).",
    );
  }

  const client = new Post2allClient({
    apiKey,
    baseUrl:
      rootOptions.baseUrl ??
      process.env.POST2ALL_BASE_URL ??
      process.env.POST2ALL_API_URL ??
      config.baseUrl ??
      defaultBaseUrl,
    clientInfo: {
      name: "cli",
      ...(CLI_VERSION !== "unknown" ? { version: CLI_VERSION } : {}),
    },
  });
  return rootOptions.profileId
    ? client.forProfile(rootOptions.profileId)
    : client;
}

function printOutput(value: unknown, asJson = false): void {
  if (asJson) {
    console.log(JSON.stringify(value, null, 2));
    return;
  }

  console.table(value as Record<string, unknown>[]);
}

function analyticsInput(options: AnalyticsOptions): AccountAnalyticsInput {
  return {
    ...(options.startDate !== undefined
      ? { startDate: options.startDate }
      : {}),
    ...(options.endDate !== undefined ? { endDate: options.endDate } : {}),
    ...(options.refresh !== undefined ? { refresh: options.refresh } : {}),
  };
}

function accountConnectionInput(
  platform: Platform,
  options: AccountConnectionOptions,
) {
  if (platform === "wircle") {
    if (!options.apiKey || !options.profileHandle) {
      throw new Error("Wircle requires --api-key and --profile-handle");
    }
    return {
      credentials: {
        apiKey: options.apiKey,
        profileHandle: options.profileHandle,
      },
    };
  }

  if (platform === "telegram") return {};

  if (options.connectionMethod !== undefined && platform !== "instagram") {
    throw new Error("--connection-method is only supported for Instagram");
  }

  return {
    ...(options.redirectUrl !== undefined
      ? { redirectUrl: options.redirectUrl }
      : {}),
    ...(options.handle !== undefined ? { handle: options.handle } : {}),
    ...(options.connectionMethod !== undefined
      ? {
          connectionMethod: instagramConnectionMethodSchema.parse(
            options.connectionMethod,
          ),
        }
      : {}),
  };
}

function printAccountConnectionStart(
  result: Awaited<ReturnType<Post2allClient["connectAccount"]>>,
): void {
  if (result.type === "oauth") {
    console.log("Open this URL to authorize the social account:");
    console.log(result.authorizationUrl);
    console.log(`Connection ID: ${result.connectionId}`);
    console.log("After authorization, check status with:");
    console.log(`post2all account connection ${result.connectionId}`);
    return;
  }

  if (result.type === "bot_code") {
    const botUsername = result.botUsername.startsWith("@")
      ? result.botUsername
      : `@${result.botUsername}`;
    console.log(
      `Open Telegram and message ${botUsername} with this connection code:`,
    );
    console.log(result.code);
    console.log(`Connection ID: ${result.connectionId}`);
    console.log("Then check status with:");
    console.log(`post2all account connection ${result.connectionId}`);
    return;
  }

  console.log(`Connected account${result.accountIds.length === 1 ? "" : "s"}:`);
  for (const accountId of result.accountIds) console.log(accountId);
}

function parseCsv(input: string): string[] {
  return input
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function parsePostMedia(
  input?: string,
): NonNullable<CreatePostInput["media"]> | undefined {
  if (input === undefined) return undefined;

  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error("media must be valid JSON");
  }
  if (!Array.isArray(value)) {
    throw new Error("media must be a JSON array");
  }

  return value.map((item, index) => {
    const parsed = postMediaInputSchema.safeParse(item);
    if (!parsed.success) {
      throw new Error(
        `Invalid media item ${index + 1}: ${parsed.error.message}`,
      );
    }
    return parsed.data;
  });
}

function parseTargets(input?: string): PostTarget[] | undefined {
  if (input === undefined) return undefined;

  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error("targets must be valid JSON");
  }

  const parsed = postTargetsSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(`Invalid targets: ${parsed.error.message}`);
  }

  return parsed.data;
}

function resolveDelivery(options: DeliveryOptions): Delivery | undefined {
  if (options.delivery && options.status) {
    throw new Error("Use --delivery or deprecated --status, not both");
  }

  const legacyMode =
    options.status === "publish_now"
      ? "now"
      : options.status === "draft" || options.status === "scheduled"
        ? options.status
        : undefined;
  const mode = options.delivery ?? legacyMode;

  if (!mode) {
    if (options.scheduledAt) {
      throw new Error("--scheduled-at requires --delivery scheduled");
    }
    return undefined;
  }

  if (mode === "scheduled") {
    if (!options.scheduledAt) {
      throw new Error("--scheduled-at is required for scheduled delivery");
    }
    return { mode, scheduledAt: options.scheduledAt };
  }

  if (options.scheduledAt) {
    throw new Error("--scheduled-at can only be used with scheduled delivery");
  }

  return { mode };
}

function printApiIssues(error: Post2allApiError): void {
  const details = error.details as ApiErrorBody | undefined;
  const issues = details?.error?.issues;
  if (!issues?.length) return;

  for (const issue of issues) {
    console.error(`  ${issue.path || "request"}: ${issue.message}`);
  }
}

function handleError(error: unknown): never {
  if (error instanceof Post2allApiError) {
    console.error(
      `API Error (${error.code}, ${error.status}): ${error.message}`,
    );
    printApiIssues(error);
    process.exit(1);
  }

  if (error instanceof Error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }

  console.error("Unknown error");
  process.exit(1);
}

const program = new Command();

program
  .name("post2all")
  .description("post2all CLI")
  .version(CLI_VERSION)
  .option("--api-key <apiKey>", "API key")
  .option("--base-url <baseUrl>", "Override API base URL")
  .option(
    "--profile-id <profileId>",
    "Scope account and post operations to one post2all profile",
  );

const profileCommand = program
  .command("profile")
  .description("Manage workspace profiles (Business and Agency)");

profileCommand
  .command("list")
  .description("List profiles in the workspace")
  .option("--external-id <externalId>", "Filter by your external customer ID")
  .option("--json", "Output JSON")
  .action(async (options: ProfileListOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listProfiles({
        externalId: options.externalId,
      });
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput(
        response.profiles.map((profile) => ({
          id: profile.id,
          name: profile.name,
          externalId: profile.externalId ?? "—",
          createdAt: profile.createdAt,
        })),
      );
    } catch (error) {
      handleError(error);
    }
  });

profileCommand
  .command("get")
  .description("Get one profile")
  .argument("<profileId>", "Profile ID")
  .option("--json", "Output JSON")
  .action(async (profileId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getProfile(profileId);
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.profile]);
    } catch (error) {
      handleError(error);
    }
  });

profileCommand
  .command("create")
  .description("Create a profile")
  .argument("<name>", "Profile name")
  .option("--external-id <externalId>", "Optional customer ID from your system")
  .option("--json", "Output JSON")
  .action(async (name: string, options: ProfileCreateOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.createProfile({
        name,
        ...(options.externalId ? { externalId: options.externalId } : {}),
      });
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.profile]);
    } catch (error) {
      handleError(error);
    }
  });

profileCommand
  .command("update")
  .description("Update a profile")
  .argument("<profileId>", "Profile ID")
  .option("--name <name>", "New profile name")
  .option("--external-id <externalId>", "Set the external customer ID")
  .option("--clear-external-id", "Remove the external customer ID")
  .option("--json", "Output JSON")
  .action(async (profileId: string, options: ProfileUpdateOptions) => {
    try {
      if (options.externalId && options.clearExternalId) {
        throw new Error("Use --external-id or --clear-external-id, not both");
      }
      const changes = {
        ...(options.name !== undefined ? { name: options.name } : {}),
        ...(options.externalId !== undefined
          ? { externalId: options.externalId }
          : options.clearExternalId
            ? { externalId: null }
            : {}),
      };
      if (Object.keys(changes).length === 0) {
        throw new Error(
          "Provide --name, --external-id, or --clear-external-id",
        );
      }
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.updateProfile(profileId, changes);
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.profile]);
    } catch (error) {
      handleError(error);
    }
  });

profileCommand
  .command("delete")
  .description("Delete a profile without deleting its accounts or posts")
  .argument("<profileId>", "Profile ID")
  .option("--json", "Output JSON")
  .action(async (profileId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.deleteProfile(profileId);
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      console.log(
        `Deleted profile ${profileId}. Its accounts and posts are now global.`,
      );
    } catch (error) {
      handleError(error);
    }
  });

const configCommand = program
  .command("config")
  .description("Manage local CLI configuration");

configCommand
  .command("set-key")
  .description(
    "Store API key in local config (omit the key or pass - to read it from stdin)",
  )
  .argument(
    "[apiKey]",
    "post2all API key; omit or use - to read from stdin and keep it out of shell history",
  )
  .addHelpText(
    "after",
    "\nExamples:\n  printf '%s' \"$POST2ALL_API_KEY\" | post2all config set-key -\n  post2all config set-key   # prompts for the key on a terminal",
  )
  .action(async (apiKeyArgument: string | undefined) => {
    try {
      const apiKey =
        apiKeyArgument === undefined || apiKeyArgument === "-"
          ? await readApiKeyFromStdin()
          : apiKeyArgument;
      if (!apiKey) {
        throw new Error("No API key provided on stdin.");
      }
      const config = await loadConfig();
      config.apiKey = apiKey;
      await saveConfig(config);
      console.log("API key saved");
    } catch (error) {
      handleError(error);
    }
  });

configCommand
  .command("whoami")
  .description("Validate current API key")
  .option("--json", "Output JSON")
  .action(async (options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listAccounts();
      const summary = {
        accounts: response.accounts.length,
        platforms: [
          ...new Set(response.accounts.map((account) => account.platform)),
        ].sort(),
      };

      if (options.json) {
        console.log(JSON.stringify(summary, null, 2));
        return;
      }

      console.log(`API key is valid. Connected accounts: ${summary.accounts}`);
      console.log(`Platforms: ${summary.platforms.join(", ") || "none"}`);
    } catch (error) {
      handleError(error);
    }
  });

program
  .command("constraints")
  .description("Get current publishing schema for selected connected accounts")
  .argument("<accountIds...>", "One or more social account IDs")
  .option("--json", "Output JSON")
  .action(async (accountIds: string[], options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getPublishingSchema(accountIds);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput(
        response.accounts.map((entry) => ({
          accountId: entry.accountId,
          platform: entry.platform,
          name: entry.name,
          textLimit: entry.capability.text.maxLength,
          media: entry.capability.media?.description ?? "None",
          discoveries: entry.discoveries.join(", ") || "none",
        })),
      );
    } catch (error) {
      handleError(error);
    }
  });

/** Non-blocking forecast warnings from create/update, printed after the result. */
function printUsageWarnings(warnings: readonly string[] | undefined): void {
  for (const warning of warnings ?? []) console.warn(`Warning: ${warning}`);
}

program
  .command("usage")
  .description(
    "Show trial and X post allowance and how many scheduled posts will fail",
  )
  .option("--json", "Output JSON")
  .action(async (options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getUsage();

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      if (!response.applicable) {
        console.log(
          response.reason === "credit_workspace"
            ? "Credit workspaces have no trial or X post allowance; X posts are billed per post."
            : "This workspace has no active plan.",
        );
        return;
      }

      console.log(
        `${response.isTrialing ? "Trial" : "Billing period"}: ${response.period.start} to ${response.period.end}`,
      );
      printOutput(
        response.limits.map((limit) => ({
          limit: limit.kind === "x_post_units" ? "X posts" : "Successful posts",
          allowance: limit.limit,
          used: limit.used,
          scheduled: limit.scheduled,
          remaining: limit.remaining,
          willFail: limit.projectedFailures,
        })),
      );
      console.log(
        `An X post with a link uses ${response.xLinkPostUnits} X posts.`,
      );
      printUsageWarnings(response.warnings);
    } catch (error) {
      handleError(error);
    }
  });

program
  .command("accounts")
  .description("List connected social accounts")
  .option("--json", "Output JSON")
  .action(async (options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listAccounts();

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput(
        response.accounts.map((account) => ({
          id: account.id,
          platform: account.platform,
          username: account.username,
          displayName: account.displayName,
          status: account.status,
          // Capability summary (not a fixed post type — composition is inferred from media)
          mediaSupport: Object.entries(account.supportedPostTypes)
            .filter(([, supported]) => supported)
            .map(([kind]) => kind)
            .join(", "),
        })),
      );
    } catch (error) {
      handleError(error);
    }
  });

const accountCommand = program
  .command("account")
  .description("Inspect a connected account");

accountCommand
  .command("platforms")
  .description("List social platforms available for API account connections")
  .option("--json", "Output JSON")
  .action(async (options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listAccountPlatforms();

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput(
        response.platforms.map((platform) => ({
          platform: platform.platform,
          name: platform.name,
          connection: platform.connectionType,
          available: platform.canConnect,
          browser: platform.requiresBrowser,
          reconnect: platform.supportsReconnect,
        })),
      );
      console.log(
        `Connected accounts: ${response.usage.totalConnected}/${response.usage.maxConnectedAccounts} (${response.usage.remainingSlots} remaining)`,
      );
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("get")
  .description("Get one connected social account")
  .argument("<accountId>", "Social account ID")
  .option("--json", "Output JSON")
  .action(async (accountId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getAccount(accountId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.account]);
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("connect")
  .description("Start a social account connection")
  .argument("<platform>", "Social platform")
  .option("--redirect-url <url>", "Return the browser to this URL after OAuth")
  .option(
    "--handle <handle>",
    "Bluesky handle or authorization server; Mastodon server or you@server",
  )
  .option(
    "--connection-method <method>",
    "Instagram only: instagram_login (default) or facebook_login",
  )
  .option(
    "--api-key <key>",
    "API key for credential-based platforms such as Wircle",
  )
  .option("--profile-handle <handle>", "Profile handle for Wircle")
  .option("--json", "Output JSON")
  .action(async (platformValue: string, options: AccountConnectionOptions) => {
    try {
      const platform = platformSchema.parse(platformValue);
      const client = await createClient(program.opts<RootOptions>());
      const result = await client.connectAccount(
        platform,
        accountConnectionInput(platform, options),
      );

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      printAccountConnectionStart(result);
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("connection")
  .description("Check an account connection started by API or CLI")
  .argument("<connectionId>", "Connection ID")
  .option("--json", "Output JSON")
  .action(async (connectionId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getAccountConnection(connectionId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput([
        {
          connectionId: response.connectionId,
          platform: response.platform,
          type: response.type,
          status: response.status,
          accountIds: response.accountIds.join(", ") || "—",
          error: response.error?.message ?? "—",
          expiresAt: response.expiresAt,
        },
      ]);
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("reconnect")
  .description("Reconnect the exact social identity for an existing account")
  .argument("<accountId>", "Social account ID")
  .option("--redirect-url <url>", "Return the browser to this URL after OAuth")
  .option(
    "--handle <handle>",
    "Bluesky handle or authorization server; Mastodon server or you@server",
  )
  .option("--api-key <key>", "Replacement Wircle API key")
  .option("--profile-handle <handle>", "Wircle profile handle")
  .option("--json", "Output JSON")
  .action(async (accountId: string, options: AccountConnectionOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const { account } = await client.getAccount(accountId);
      const input = accountConnectionInput(account.platform, options);
      const result = await client.reconnectAccount(accountId, input);

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      printAccountConnectionStart(result);
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("disconnect")
  .description("Disconnect a social account from post2all")
  .argument("<accountId>", "Social account ID")
  .option("--json", "Output JSON")
  .action(async (accountId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.disconnectAccount(accountId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      console.log(`Disconnected account ${accountId}.`);
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("profile")
  .description("Assign a connected account to a profile or clear its profile")
  .argument("<accountId>", "Social account ID")
  .argument("[profileId]", "Destination profile ID")
  .option("--clear", "Clear the account's profile assignment")
  .option("--json", "Output JSON")
  .action(
    async (
      accountId: string,
      profileId: string | undefined,
      options: AccountProfileOptions,
    ) => {
      try {
        if (options.clear && profileId) {
          throw new Error("Use a profile ID or --clear, not both");
        }
        if (!options.clear && !profileId) {
          throw new Error("Provide a profile ID or use --clear");
        }
        const client = await createClient(program.opts<RootOptions>());
        const response = await client.setAccountProfile(
          accountId,
          options.clear ? null : profileId!,
        );
        if (options.json) {
          console.log(JSON.stringify(response, null, 2));
          return;
        }
        console.log(
          options.clear
            ? `Cleared the profile assignment for account ${accountId}.`
            : `Assigned account ${accountId} to profile ${profileId}.`,
        );
      } catch (error) {
        handleError(error);
      }
    },
  );

accountCommand
  .command("publishing-options")
  .alias("options")
  .description(
    "Get platform capabilities and account-specific publishing choices",
  )
  .argument("<accountIds...>", "One or more social account IDs")
  .option(
    "--audio-search [query]",
    "Search Instagram Reel audio (accounts with the reelAudio lookup); omit the query for trending audio",
  )
  .option(
    "--audio-type <type>",
    "Reel audio catalog: music (default) or original_sound",
  )
  .option("--json", "Output JSON")
  .action(
    async (
      accountIds: string[],
      options: {
        json?: boolean;
        audioSearch?: string | boolean;
        audioType?: string;
      },
    ) => {
      try {
        if (
          options.audioType !== undefined &&
          !reelAudioTypeSchema.safeParse(options.audioType).success
        ) {
          throw new Error("--audio-type must be music or original_sound");
        }
        const searchAudio =
          options.audioSearch !== undefined || options.audioType !== undefined;
        const client = await createClient(program.opts<RootOptions>());
        const reelAudioSearch: ReelAudioSearch = {
          ...(typeof options.audioSearch === "string"
            ? { query: options.audioSearch }
            : {}),
          ...(options.audioType
            ? { audioType: options.audioType as ReelAudioSearch["audioType"] }
            : {}),
        };
        const response = await client.getPublishingOptions(
          accountIds,
          searchAudio ? { reelAudioSearch } : {},
        );

        if (options.json) {
          console.log(JSON.stringify(response, null, 2));
          return;
        }

        printOutput(
          response.accounts.map((account) => ({
            accountId: account.accountId,
            platform: account.platform,
            boards: account.boards?.length ?? 0,
            destinations: account.destinations?.length ?? 0,
            creatorInfo: account.creatorInfo ? "available" : "none",
            ...(searchAudio
              ? { reelAudio: account.reelAudio?.length ?? 0 }
              : {}),
          })),
        );
        const tracks = response.accounts.flatMap((account) =>
          (account.reelAudio ?? []).map((track) => ({
            accountId: account.accountId,
            reelAudioId: track.id,
            title: track.title,
            artist: track.artist ?? "",
            seconds:
              track.durationMs === null
                ? ""
                : Math.round(track.durationMs / 1000),
          })),
        );
        if (tracks.length > 0) printOutput(tracks);
      } catch (error) {
        handleError(error);
      }
    },
  );

accountCommand
  .command("analytics")
  .description("Get account-level social analytics and trends")
  .argument("<accountId>", "Social account ID")
  .option("--start-date <date>", "Inclusive analytics start date (YYYY-MM-DD)")
  .option("--end-date <date>", "Inclusive analytics end date (YYYY-MM-DD)")
  .option("--refresh", "Fetch fresh provider analytics instead of using cache")
  .option("--json", "Output JSON")
  .action(async (accountId: string, options: AnalyticsOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getAccountAnalytics(
        accountId,
        analyticsInput(options),
      );

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      console.log(
        `${response.account.platform} account analytics · ${response.range.startDate} → ${response.range.endDate} · ${response.status}`,
      );
      if (response.message) console.log(response.message);
      const definitions = new Map(
        response.capabilities.accountMetricDefinitions.map((definition) => [
          definition.key,
          definition,
        ]),
      );
      printOutput(
        response.metrics.map((metric) => {
          const definition = definitions.get(metric.key);
          const comparison = response.comparisons[metric.key];
          return {
            metric: definition?.label ?? metric.key,
            value: metric.value,
            change:
              comparison?.unit === "percentage_points"
                ? `${comparison.delta >= 0 ? "+" : ""}${comparison.delta} pp`
                : comparison?.percent !== undefined
                  ? `${comparison.percent >= 0 ? "+" : ""}${comparison.percent.toFixed(1)}%`
                  : comparison
                    ? `${comparison.delta >= 0 ? "+" : ""}${comparison.delta}`
                    : "—",
          };
        }),
      );
    } catch (error) {
      handleError(error);
    }
  });

accountCommand
  .command("analytics-posts")
  .description("List provider-wide post analytics for a connected account")
  .argument("<accountId>", "Social account ID")
  .option("--start-date <date>", "Inclusive analytics start date (YYYY-MM-DD)")
  .option("--end-date <date>", "Inclusive analytics end date (YYYY-MM-DD)")
  .option("--cursor <cursor>", "Pagination cursor")
  .option("--limit <limit>", "Posts per page (maximum 50)")
  .option(
    "--sort-by <metric>",
    `Sort by ${analyticsSortBySchema.options.join(", ")}`,
  )
  .option("--sort-direction <direction>", "Sort direction: asc or desc")
  .option("--refresh", "Fetch fresh provider analytics instead of using cache")
  .option("--json", "Output JSON")
  .action(async (accountId: string, options: AccountAnalyticsPostsOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listAccountAnalyticsPosts(accountId, {
        ...analyticsInput(options),
        ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
        ...(options.limit !== undefined
          ? { limit: Number(options.limit) }
          : {}),
        ...(options.sortBy !== undefined ? { sortBy: options.sortBy } : {}),
        ...(options.sortDirection !== undefined
          ? { sortDirection: options.sortDirection }
          : {}),
      });

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      console.log(
        `${response.account.platform} post analytics · ${response.range.startDate} → ${response.range.endDate} · ${response.status}`,
      );
      if (response.message) console.log(response.message);
      printOutput(
        response.posts.map((post) => {
          const metrics = new Map(
            post.metrics.map((metric) => [metric.key, metric.value]),
          );
          return {
            platformPostId: post.platformPostId,
            publishedAt: post.publishedAt,
            origin: post.origin,
            views: metrics.get("views") ?? metrics.get("impressions") ?? "—",
            reach: metrics.get("reach") ?? "—",
            likes: metrics.get("likes") ?? "—",
            comments: metrics.get("comments") ?? metrics.get("replies") ?? "—",
            shares: metrics.get("shares") ?? metrics.get("reposts") ?? "—",
          };
        }),
      );
      console.log(
        `Posts: ${response.pagination.postCount ?? "unknown"}, hasMore=${response.pagination.hasMore}${response.pagination.nextCursor ? `, nextCursor=${response.pagination.nextCursor}` : ""}`,
      );
    } catch (error) {
      handleError(error);
    }
  });

const postCommand = program
  .command("post")
  .description("Create and inspect posts");

postCommand
  .command("create")
  .description(
    "Create a draft, scheduled post, or immediate publish (composition inferred from media)",
  )
  .option("--content <text>", "Shared/default post content")
  .option(
    "--targets <json>",
    "PostTarget[] JSON with platform, accountId, and settings",
  )
  .option("--delivery <mode>", "Delivery mode: draft, now, or scheduled")
  .option(
    "--scheduled-at <isoDate>",
    "Timezone-aware ISO date for scheduled delivery",
  )
  .option(
    "--media <json>",
    "Post media JSON array with either id or public HTTPS url, plus optional altText",
  )
  .option(
    "--media-ids <ids>",
    "Deprecated: comma-separated IDs from `media upload`",
  )
  .option(
    "--status <status>",
    "Deprecated alias: draft, scheduled, or publish_now",
  )
  .option("--json", "Output JSON")
  .action(async (options: PostCreateOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const targets = parseTargets(options.targets);
      const delivery = resolveDelivery(options);
      const media = parsePostMedia(options.media);
      if (media !== undefined && options.mediaIds !== undefined) {
        throw new Error("Use --media or --media-ids, not both");
      }

      const payload: CreatePostInput = {
        ...(options.content !== undefined ? { content: options.content } : {}),
        ...(targets !== undefined ? { targets } : {}),
        ...(delivery !== undefined ? { delivery } : {}),
        ...(media !== undefined ? { media } : {}),
        ...(options.mediaIds !== undefined
          ? { mediaIds: parseCsv(options.mediaIds) }
          : {}),
      };

      const response = await client.createPost(payload);
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.post]);
      printUsageWarnings(response.warnings);
    } catch (error) {
      handleError(error);
    }
  });

const mediaCommand = program
  .command("media")
  .description("Upload media for use in posts");

mediaCommand
  .command("upload")
  .description(
    "Upload local media files or securely import a public HTTPS media URL",
  )
  .argument("[paths...]", "Image or video file paths")
  .option(
    "--url <url>",
    "Public HTTPS image/video URL to import into post2all storage",
  )
  .option("--filename <name>", "Optional filename to use when importing --url")
  .option("--json", "Output JSON")
  .action(
    async (
      paths: string[],
      options: { url?: string; filename?: string; json?: boolean },
    ) => {
      try {
        const client = await createClient(program.opts<RootOptions>());
        if (options.url && paths.length > 0) {
          throw new Error("Use local paths or --url, not both");
        }
        if (options.filename && !options.url) {
          throw new Error("--filename requires --url");
        }
        if (!options.url && paths.length === 0) {
          throw new Error("Provide at least one local path or --url");
        }

        const media = options.url
          ? [
              (await client.uploadMediaFromUrl(options.url, options.filename))
                .media,
            ]
          : (
              await Promise.all(paths.map((path) => client.uploadMedia(path)))
            ).map((result) => result.media);
        const output = { media };
        if (options.json) {
          console.log(JSON.stringify(output, null, 2));
          return;
        }
        printOutput(output.media);
      } catch (error) {
        handleError(error);
      }
    },
  );

postCommand
  .command("get")
  .description("Get post details")
  .argument("<postId>", "Post ID")
  .option("--json", "Output JSON")
  .action(async (postId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getPost(postId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput([
        {
          id: response.post.id,
          status: response.post.status,
          targets: response.post.targets.length,
          scheduledAt: response.post.scheduledAt,
          publishedAt: response.post.publishedAt,
          createdAt: response.post.createdAt,
        },
      ]);
    } catch (error) {
      handleError(error);
    }
  });

postCommand
  .command("analytics")
  .description("Get per-target analytics for one post2all post")
  .argument("<postId>", "Post ID")
  .option("--refresh", "Fetch fresh provider analytics instead of using cache")
  .option("--json", "Output JSON")
  .action(async (postId: string, options: PostAnalyticsOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.getPostAnalytics(
        postId,
        options.refresh === undefined ? {} : { refresh: options.refresh },
      );

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput(
        response.targets.map((target) => {
          const metrics = new Map(
            target.metrics.map((metric) => [metric.key, metric.value]),
          );
          return {
            postAccountId: target.postAccountId,
            platform: target.platform,
            status: target.analyticsStatus,
            views: metrics.get("views") ?? metrics.get("impressions") ?? "—",
            reach: metrics.get("reach") ?? "—",
            likes: metrics.get("likes") ?? "—",
            comments: metrics.get("comments") ?? metrics.get("replies") ?? "—",
            message: target.message ?? "",
          };
        }),
      );
    } catch (error) {
      handleError(error);
    }
  });

postCommand
  .command("update")
  .description("Update a draft, scheduled, failed, or partially failed post")
  .argument("<postId>", "Post ID")
  .option("--content <text>", "Shared/default post content")
  .option("--targets <json>", "Replacement PostTarget[] JSON")
  .option("--delivery <mode>", "Delivery mode: draft, now, or scheduled")
  .option(
    "--scheduled-at <isoDate>",
    "Timezone-aware ISO date for scheduled delivery",
  )
  .option(
    "--media <json>",
    "Replacement post media JSON array with either id or public HTTPS url, plus optional altText",
  )
  .option(
    "--media-ids <ids>",
    "Deprecated: replacement comma-separated media IDs",
  )
  .option(
    "--status <status>",
    "Deprecated alias: draft, scheduled, or publish_now",
  )
  .option("--json", "Output JSON")
  .action(async (postId: string, options: PostUpdateOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const targets = parseTargets(options.targets);
      const delivery = resolveDelivery(options);
      const media = parsePostMedia(options.media);
      if (media !== undefined && options.mediaIds !== undefined) {
        throw new Error("Use --media or --media-ids, not both");
      }
      const input: UpdatePostInput = {
        ...(options.content !== undefined ? { content: options.content } : {}),
        ...(targets !== undefined ? { targets } : {}),
        ...(delivery !== undefined ? { delivery } : {}),
        ...(media !== undefined ? { media } : {}),
        ...(options.mediaIds !== undefined
          ? { mediaIds: parseCsv(options.mediaIds) }
          : {}),
      };

      const response = await client.updatePost(postId, input);
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.post]);
      printUsageWarnings(response.warnings);
    } catch (error) {
      handleError(error);
    }
  });

postCommand
  .command("retry")
  .description("Retry only the failed accounts for a failed post")
  .argument("<postId>", "Post ID")
  .option(
    "--scheduled-at <isoDate>",
    "Timezone-aware ISO date for scheduled retry",
  )
  .option("--json", "Output JSON")
  .action(
    async (
      postId: string,
      options: { scheduledAt?: string; json?: boolean },
    ) => {
      try {
        const client = await createClient(program.opts<RootOptions>());
        const input: RetryPostInput = options.scheduledAt
          ? { scheduledAt: options.scheduledAt }
          : {};
        const response = await client.retryPost(postId, input);
        if (options.json) {
          console.log(JSON.stringify(response, null, 2));
          return;
        }
        printOutput([response.retry]);
      } catch (error) {
        handleError(error);
      }
    },
  );

for (const action of ["retry", "cancel"] as const) {
  postCommand
    .command(`first-comment-${action}`)
    .description(
      action === "retry"
        ? "Retry a first comment whose delivery failed on one post target"
        : "Cancel a first comment that has not been sent yet on one post target",
    )
    .argument("<postId>", "Post ID")
    .requiredOption(
      "--post-account-id <id>",
      "Post target ID from `post get <postId> --json`",
    )
    .option("--json", "Output JSON")
    .action(
      async (
        postId: string,
        options: { postAccountId: string; json?: boolean },
      ) => {
        try {
          const client = await createClient(program.opts<RootOptions>());
          const response =
            action === "retry"
              ? await client.retryFirstComment(postId, options.postAccountId)
              : await client.cancelFirstComment(postId, options.postAccountId);
          if (options.json) {
            console.log(JSON.stringify(response, null, 2));
            return;
          }
          printOutput([response]);
        } catch (error) {
          handleError(error);
        }
      },
    );
}

postCommand
  .command("delete-published")
  .description(
    "Delete one published social post without deleting the post2all post",
  )
  .argument("<postId>", "Post ID")
  .requiredOption(
    "--post-account-id <id>",
    "Post target ID from `post get <postId> --json`",
  )
  .option("--json", "Output JSON")
  .action(
    async (
      postId: string,
      options: { postAccountId: string; json?: boolean },
    ) => {
      try {
        const client = await createClient(program.opts<RootOptions>());
        const response = await client.deletePublishedPost(
          postId,
          options.postAccountId,
        );

        if (options.json) {
          console.log(JSON.stringify(response, null, 2));
          return;
        }
        printOutput([response]);
      } catch (error) {
        handleError(error);
      }
    },
  );

postCommand
  .command("delete")
  .description("Delete a post from post2all (published social posts stay live)")
  .argument("<postId>", "Post ID")
  .option("--json", "Output JSON")
  .action(async (postId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.deletePost(postId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      console.log(`Post removed from post2all: ${response.success}`);
    } catch (error) {
      handleError(error);
    }
  });

postCommand
  .command("cancel")
  .description("Cancel a scheduled post and move it back to draft")
  .argument("<postId>", "Post ID")
  .option("--json", "Output JSON")
  .action(async (postId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.cancelPost(postId);

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput([response.post]);
    } catch (error) {
      handleError(error);
    }
  });

program
  .command("posts")
  .description("List posts")
  .option("--page <page>", "Page number")
  .option("--limit <limit>", "Items per page")
  .option("--status <status>", "Filter by post status")
  .option("--json", "Output JSON")
  .action(async (options: PostsOptions) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listPosts({
        page: options.page ? Number(options.page) : undefined,
        limit: options.limit ? Number(options.limit) : undefined,
        status: options.status,
      });

      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }

      printOutput(
        response.posts.map((post) => ({
          id: post.id,
          status: post.status,
          targets: post.targets.length,
          scheduledAt: post.scheduledAt,
          publishedAt: post.publishedAt,
          createdAt: post.createdAt,
        })),
      );
      console.log(
        `Page ${response.pagination.page}, limit ${response.pagination.limit}, hasMore=${response.pagination.hasMore}`,
      );
    } catch (error) {
      handleError(error);
    }
  });

// ─── Comment automations ─────────────────────────────────────────────────────

function collectValues(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

/** Flags → instagramCommentHook* settings. Rules (limits, required message) stay server-side. */
function automationSettings(
  options: AutomationSettingsOptions,
): CommentAutomationSettingsInput {
  const settings: Record<string, unknown> = {};
  if (options.keyword?.length) {
    settings.instagramCommentHookKeywords = options.keyword.flatMap(parseCsv);
  }
  if (options.exclude?.length) {
    settings.instagramCommentHookExcludeKeywords =
      options.exclude.flatMap(parseCsv);
  }
  if (options.matchMode !== undefined) {
    settings.instagramCommentHookMatchMode = options.matchMode;
  }
  if (options.matchType !== undefined) {
    settings.instagramCommentHookMatchType = options.matchType;
  }
  if (typeof options.dm === "string") {
    settings.instagramCommentHookReplyMessage = options.dm;
    settings.instagramCommentHookDmEnabled = true;
  } else if (options.dm === false) {
    settings.instagramCommentHookDmEnabled = false;
  }
  if (typeof options.publicReply === "string") {
    settings.instagramCommentHookPublicReplyMessage = options.publicReply;
    settings.instagramCommentHookPublicReplyEnabled = true;
  } else if (options.publicReply === false) {
    settings.instagramCommentHookPublicReplyEnabled = false;
  }
  return settings as CommentAutomationSettingsInput;
}

function addAutomationSettingsOptions(command: Command): Command {
  return command
    .option(
      "--keyword <keyword>",
      "Trigger keyword (repeatable or comma-separated)",
      collectValues,
    )
    .option("--match-mode <mode>", "any (every comment) or keywords")
    .option(
      "--match-type <type>",
      "Keyword matching: exact, contains, full_word, or begins_with",
    )
    .option(
      "--exclude <keyword>",
      "Never reply to comments containing this keyword (repeatable)",
      collectValues,
    )
    .option("--dm <message>", "Private DM sent to the commenter")
    .option("--no-dm", "Do not send a DM (public reply only)")
    .option("--public-reply <message>", "Public reply posted under the comment")
    .option("--no-public-reply", "Turn the public reply off");
}

function normalizePostUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.hostname.replace(/^www\./, "")}${path}`.toLowerCase();
  } catch {
    return url.trim().replace(/\/+$/, "").toLowerCase();
  }
}

const POST_URL_LOOKUP_MAX_WINDOWS = 8;
const POST_URL_LOOKUP_MAX_REQUESTS = 60;

/** Finds the Instagram post id for a permalink by paging the account's post listing. */
async function resolvePlatformPostIdFromUrl(
  client: Post2allClient,
  accountId: string,
  postUrl: string,
): Promise<string> {
  const target = normalizePostUrl(postUrl);
  const dayMs = 24 * 60 * 60 * 1000;
  const windowDays = ANALYTICS_LIMITS.maxRangeDays;
  let end = new Date();
  let requests = 0;
  for (let window = 0; window < POST_URL_LOOKUP_MAX_WINDOWS; window += 1) {
    const start = new Date(end.getTime() - (windowDays - 1) * dayMs);
    let cursor: string | undefined;
    do {
      if (requests >= POST_URL_LOOKUP_MAX_REQUESTS) break;
      requests += 1;
      const page = await client.listAccountAnalyticsPosts(accountId, {
        startDate: start.toISOString().slice(0, 10),
        endDate: end.toISOString().slice(0, 10),
        limit: ANALYTICS_LIMITS.maxPostsPageSize,
        ...(cursor ? { cursor } : {}),
      });
      const match = page.posts.find(
        (post) =>
          post.platformPostUrl &&
          normalizePostUrl(post.platformPostUrl) === target,
      );
      if (match) return match.platformPostId;
      cursor = page.pagination.nextCursor ?? undefined;
    } while (cursor);
    end = new Date(start.getTime() - dayMs);
  }
  throw new Error(
    `No post matching ${postUrl} was found on this account in the last ${POST_URL_LOOKUP_MAX_WINDOWS * windowDays} days. Pass --post-id with the Instagram post id instead.`,
  );
}

function automationRow(automation: CommentAutomation) {
  const settings = automation.settings;
  return {
    id: automation.id,
    status: automation.status,
    account: automation.account.username ?? automation.account.id ?? "—",
    post:
      automation.scope === "account"
        ? automation.excludedPosts.length > 0
          ? `All posts except ${automation.excludedPosts.length}`
          : "All posts"
        : (automation.post.url ?? automation.post.platformPostId ?? "—"),
    trigger:
      settings.instagramCommentHookMatchMode === "any"
        ? "any comment"
        : settings.instagramCommentHookKeywords.join(", "),
    dm: settings.instagramCommentHookDmEnabled ? "yes" : "no",
    publicReply: settings.instagramCommentHookPublicReplyEnabled ? "yes" : "no",
    sent7d: automation.stats.sent7d,
    failed7d: automation.stats.failed7d,
  };
}

function printAutomationWrite(
  result: { automation: CommentAutomation; warnings: string[] },
  heading: string,
): void {
  console.log(heading);
  printOutput([automationRow(result.automation)]);
  if (result.automation.pausedReason) {
    console.log(`Paused by post2all: ${result.automation.pausedReason}`);
  }
  for (const warning of result.warnings) console.warn(`Warning: ${warning}`);
}

const automationCommand = program
  .command("automation")
  .description(
    "Manage Instagram comment automations (auto DM and public replies on one post or on all posts)",
  );

automationCommand
  .command("list")
  .description("List comment automations")
  .option("--account <accountId>", "Filter by social account ID")
  .option("--enabled", "Only automations that are switched on")
  .option("--disabled", "Only automations that are switched off")
  .option(
    "--status <status>",
    `Filter by ${commentAutomationStatusSchema.options.join(", ")}`,
  )
  .option(
    "--scope <scope>",
    "post (automations on one post) or account (automations on all posts)",
  )
  .option("--cursor <cursor>", "Pagination cursor")
  .option("--limit <limit>", "Items per page (maximum 100)")
  .option("--json", "Output JSON")
  .action(async (options: AutomationListOptions) => {
    try {
      if (options.enabled && options.disabled) {
        throw new Error("Use either --enabled or --disabled, not both.");
      }
      if (
        options.scope !== undefined &&
        !commentAutomationScopeSchema.safeParse(options.scope).success
      ) {
        throw new Error("--scope must be post or account.");
      }
      const client = await createClient(program.opts<RootOptions>());
      const response = await client.listCommentAutomations({
        ...(options.account !== undefined
          ? { accountId: options.account }
          : {}),
        ...(options.enabled ? { enabled: true } : {}),
        ...(options.disabled ? { enabled: false } : {}),
        ...(options.status !== undefined
          ? {
              status: options.status as NonNullable<
                Parameters<Post2allClient["listCommentAutomations"]>[0]
              >["status"],
            }
          : {}),
        ...(options.scope !== undefined
          ? {
              scope: commentAutomationScopeSchema.parse(options.scope),
            }
          : {}),
        ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
        ...(options.limit !== undefined
          ? { limit: Number(options.limit) }
          : {}),
      });
      if (options.json) {
        console.log(JSON.stringify(response, null, 2));
        return;
      }
      printOutput(response.automations.map(automationRow));
      console.log(
        `hasMore=${response.pagination.hasMore}${response.pagination.nextCursor ? `, nextCursor=${response.pagination.nextCursor}` : ""}`,
      );
    } catch (error) {
      handleError(error);
    }
  });

automationCommand
  .command("get")
  .description("Show one comment automation with its recent deliveries")
  .argument("<automationId>", "Comment automation ID")
  .option("--json", "Output JSON")
  .action(async (automationId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const [{ automation }, deliveries] = await Promise.all([
        client.getCommentAutomation(automationId),
        client.listCommentAutomationDeliveries(automationId, { limit: 10 }),
      ]);
      if (options.json) {
        console.log(
          JSON.stringify(
            { automation, recentDeliveries: deliveries.deliveries },
            null,
            2,
          ),
        );
        return;
      }
      printOutput([automationRow(automation)]);
      if (automation.pausedReason) {
        console.log(`Paused by post2all: ${automation.pausedReason}`);
      }
      const settings = automation.settings;
      console.log(
        `Match: ${settings.instagramCommentHookMatchMode} (${settings.instagramCommentHookMatchType})${settings.instagramCommentHookExcludeKeywords.length ? `, excluding ${settings.instagramCommentHookExcludeKeywords.join(", ")}` : ""}`,
      );
      if (settings.instagramCommentHookDmEnabled) {
        console.log(`DM: ${settings.instagramCommentHookReplyMessage}`);
      }
      if (settings.instagramCommentHookPublicReplyEnabled) {
        console.log(
          `Public reply: ${settings.instagramCommentHookPublicReplyMessage ?? ""}`,
        );
      }
      if (automation.excludedPosts.length > 0) {
        console.log(
          `Left out: ${automation.excludedPosts.map((post) => post.url ?? post.platformPostId).join(", ")}`,
        );
      }
      console.log("Recent deliveries:");
      printOutput(deliveryRows(deliveries.deliveries));
    } catch (error) {
      handleError(error);
    }
  });

function deliveryRows(
  deliveries: Awaited<
    ReturnType<Post2allClient["listCommentAutomationDeliveries"]>
  >["deliveries"],
) {
  return deliveries.map((delivery) => ({
    createdAt: delivery.createdAt,
    commenter: delivery.commenterUsername ?? "—",
    comment:
      delivery.commentText.length > 60
        ? `${delivery.commentText.slice(0, 59)}…`
        : delivery.commentText,
    status: delivery.status,
    dm: delivery.dmSent ? "sent" : "—",
    publicReply: delivery.publicReplySent ? "sent" : "—",
    error: delivery.error ?? delivery.publicReplyError ?? "",
  }));
}

addAutomationSettingsOptions(
  automationCommand
    .command("create")
    .description(
      "Create an automation on an existing Instagram post (published through post2all or not), or on all posts with --all-posts",
    )
    .requiredOption("--account <accountId>", "Instagram social account ID")
    .option("--post-id <platformPostId>", "Instagram post id")
    .option(
      "--post-url <url>",
      "Instagram post link; resolved through the account's post listing",
    )
    .option(
      "--all-posts",
      "Run on every post of the account, including new ones (keywords only)",
    )
    .option(
      "--exclude-post <platformPostId>",
      "With --all-posts: leave this post out (repeatable or comma-separated)",
      collectValues,
    )
    .option("--idempotency-key <key>", "Idempotency-Key for safe retries")
    .option("--json", "Output JSON"),
).action(async (options: AutomationCreateOptions) => {
  try {
    const targets = [options.postId, options.postUrl, options.allPosts].filter(
      Boolean,
    ).length;
    if (targets !== 1) {
      throw new Error(
        "Pass exactly one of --post-id, --post-url, or --all-posts.",
      );
    }
    if (options.excludePost && !options.allPosts) {
      throw new Error("--exclude-post only works with --all-posts.");
    }
    const client = await createClient(program.opts<RootOptions>());
    const target = options.allPosts
      ? {
          scope: "account" as const,
          ...(options.excludePost
            ? { excludedPostIds: options.excludePost.flatMap(parseCsv) }
            : {}),
        }
      : {
          platformPostId:
            options.postId ??
            (await resolvePlatformPostIdFromUrl(
              client,
              options.account,
              options.postUrl!,
            )),
        };
    const result = await client.createCommentAutomation(
      {
        accountId: options.account,
        ...target,
        settings: automationSettings(options),
      },
      options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {},
    );
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    printAutomationWrite(
      result,
      result.created
        ? "Comment automation created."
        : "This post already had a comment automation; it was updated.",
    );
  } catch (error) {
    handleError(error);
  }
});

addAutomationSettingsOptions(
  automationCommand
    .command("update")
    .description("Change an automation's rules, or pause/resume it")
    .argument("<automationId>", "Comment automation ID")
    .option("--enable", "Turn the automation on (also clears a system pause)")
    .option("--disable", "Pause the automation")
    .option(
      "--exclude-post <platformPostId>",
      "Automations on all posts: posts to leave out; replaces the list (repeatable)",
      collectValues,
    )
    .option(
      "--no-excluded-posts",
      "Automations on all posts: leave no posts out",
    )
    .option("--json", "Output JSON"),
).action(async (automationId: string, options: AutomationUpdateOptions) => {
  try {
    if (options.enable && options.disable) {
      throw new Error("Use either --enable or --disable, not both.");
    }
    // Commander turns --no-excluded-posts into `excludedPosts: false`.
    const clearExcluded = options.excludedPosts === false;
    if (clearExcluded && options.excludePost) {
      throw new Error("Use either --exclude-post or --no-excluded-posts.");
    }
    const settings = automationSettings(options);
    const client = await createClient(program.opts<RootOptions>());
    const result = await client.updateCommentAutomation(automationId, {
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
      ...(options.enable ? { enabled: true } : {}),
      ...(options.disable ? { enabled: false } : {}),
      ...(options.excludePost
        ? { excludedPostIds: options.excludePost.flatMap(parseCsv) }
        : {}),
      ...(clearExcluded ? { excludedPostIds: [] } : {}),
    });
    if (options.json) {
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    printAutomationWrite(result, "Comment automation updated.");
  } catch (error) {
    handleError(error);
  }
});

automationCommand
  .command("delete")
  .description("Delete a comment automation")
  .argument("<automationId>", "Comment automation ID")
  .option("--json", "Output JSON")
  .action(async (automationId: string, options: { json?: boolean }) => {
    try {
      const client = await createClient(program.opts<RootOptions>());
      const result = await client.deleteCommentAutomation(automationId);
      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
        return;
      }
      console.log(`Deleted comment automation ${automationId}.`);
    } catch (error) {
      handleError(error);
    }
  });

automationCommand
  .command("deliveries")
  .description("List the comments an automation answered, newest first")
  .argument("<automationId>", "Comment automation ID")
  .option("--cursor <cursor>", "Pagination cursor")
  .option("--limit <limit>", "Items per page (maximum 100)")
  .option("--json", "Output JSON")
  .action(
    async (
      automationId: string,
      options: { cursor?: string; limit?: string; json?: boolean },
    ) => {
      try {
        const client = await createClient(program.opts<RootOptions>());
        const response = await client.listCommentAutomationDeliveries(
          automationId,
          {
            ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
            ...(options.limit !== undefined
              ? { limit: Number(options.limit) }
              : {}),
          },
        );
        if (options.json) {
          console.log(JSON.stringify(response, null, 2));
          return;
        }
        printOutput(deliveryRows(response.deliveries));
        console.log(
          `hasMore=${response.pagination.hasMore}${response.pagination.nextCursor ? `, nextCursor=${response.pagination.nextCursor}` : ""}`,
        );
      } catch (error) {
        handleError(error);
      }
    },
  );

program
  .parseAsync(process.argv)
  .then(() => maybeNotifyCliUpdate())
  .catch(handleError);
