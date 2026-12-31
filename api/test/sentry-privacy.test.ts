import * as Sentry from "@sentry/cloudflare";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import worker from "../src/index.ts";

const { envelopes } = vi.hoisted(function () {
  const captured: unknown[] = [];
  vi.stubGlobal("caches", {
    open: vi.fn(async () => ({
      match: vi.fn(async () => undefined),
      put: vi.fn(async () => undefined),
    })),
  });
  return { envelopes: captured };
});

const address = "0x1234567890abcdef1234567890abcdef12345678";
const paddedAddress = `000000000000000000000000${address.slice(2)}`;
const otherAddress = "abcdefabcdefabcdefabcdefabcdefabcdefabcd";
const headerMarker = "zq-header-marker";
const queryMarker = "zq-query-marker";

async function fail() {
  Sentry.addBreadcrumb({
    data: { arguments: [address], url: `https://example.com/${address}` },
    message: `Breadcrumb ${address}`,
  });
  Sentry.captureEvent({
    contexts: { culture: { timezone: "America/New_York" } },
    exception: {
      values: [
        {
          value: `stored ${address} 0xa9059cbb${paddedAddress} result 0x${paddedAddress}${"0".repeat(24)}${otherAddress}`,
        },
      ],
    },
    extra: {
      addressMap: { [address]: "keyed value" },
      details: { accounts: [address, `account ${address}`] },
    },
    message: `Event for ${address}`,
    request: {
      headers: { "x-test-header": headerMarker },
      url: `https://example.com/${address}`,
    },
    tags: { account: address, count: 5 },
    transaction: `GET /stored/${address}`,
  });
  console.error(`Route error ${address}`, { account: address });
  Sentry.logger.error("Keyed log", { [address]: "log attribute value" });
  throw new Error(`Account ${address}`);
}

// eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- Multi-statement mock factory.
vi.mock("@sentry/cloudflare", async function (importOriginal) {
  const sentry = await importOriginal<typeof import("@sentry/cloudflare")>();
  return {
    ...sentry,
    // eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- Keep method shorthand.
    withSentry(
      options: (env: Env) => Sentry.CloudflareOptions,
      handler: ExportedHandler<Env>,
    ) {
      return sentry.withSentry(
        (env: Env) => ({
          ...options(env),
          cacheClient: false,
          enableLogs: true,
          transport: () => ({
            flush: async () => true,
            async send(envelope) {
              envelopes.push(envelope);
              return {};
            },
          }),
        }),
        handler,
      );
    },
  };
});

vi.mock("../src/hemi-earn/cost-basis.ts", () => ({
  getCostBasis: vi.fn(fail),
}));
vi.mock("../src/hemi-earn/requests.ts", () => ({
  getRequests: vi.fn(fail),
}));
vi.mock("../src/variable-stake.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/variable-stake.ts")>()),
  getCostBasis: vi.fn(fail),
  getUserExitTickets: vi.fn(fail),
  getUserRewards: vi.fn(fail),
}));
vi.mock("../src/ve-vetro.ts", () => ({ getVeVetro: vi.fn(fail) }));
vi.mock("../src/terms-acceptance-store.ts", () => ({
  getAcceptance: vi.fn(fail),
  saveAcceptance: vi.fn(),
}));

beforeEach(function () {
  envelopes.length = 0;
});

afterAll(() => vi.unstubAllGlobals());

describe("Sentry privacy", function () {
  it.each([
    "/hemi-earn/cost-basis",
    "/hemi-earn/requests",
    "/variable-stake/cost-basis",
    "/variable-stake/rewards",
    "/variable-stake/exit-tickets",
    "/ve-vetro",
    "/hemi-earn/terms/acceptance",
  ])("redacts a failed request to %s", async function (route) {
    const pending: Promise<unknown>[] = [];
    const request = new Request(
      `https://api.example.com${route}/${address}?note=${queryMarker}`,
      {
        headers: { "user-agent": headerMarker, "x-test-header": headerMarker },
      },
    );
    Object.assign(request, { cf: { timezone: "America/New_York" } });
    const response = await worker.fetch(
      request,
      {
        HEMI_EARN_INDEXER_URL: "https://example.com/graphql",
        ORIGINS: "https://example.com",
        SENTRY_DSN: "https://public@example.com/1",
        VE_VETRO_SUBGRAPH_URL: "https://example.com/graphql",
        VETRO_APP_SUBGRAPH_URL: "https://example.com/graphql",
      } as Env,
      {
        passThroughOnException: vi.fn(),
        props: {},
        waitUntil: (promise) => pending.push(promise),
      },
    );
    await Promise.all(pending);

    expect(response.status).toBe(500);
    const items = envelopes.flatMap(
      (envelope) => (envelope as [unknown, [{ type: string }, unknown][]])[1],
    );
    const events = items
      .filter(([header]) => header.type === "event")
      .map(([, event]) => event);
    expect(events).toHaveLength(2);
    const serialized = JSON.stringify(envelopes);
    expect(serialized).not.toContain(address);
    expect(serialized).not.toContain(paddedAddress);
    expect(serialized).not.toContain(otherAddress);
    expect(serialized).not.toContain(headerMarker);
    expect(serialized).not.toContain(queryMarker);
    expect(serialized).not.toContain("America/New_York");
    expect(serialized).toContain("[address]");
    expect(serialized).toContain("0xa9059cbb[data]");
    expect(serialized).toContain("result 0x00000000[data]");
    expect(serialized).toContain(`https://api.example.com${route}/[address]`);
    expect(serialized).toContain("GET /stored/[address]");
    expect(serialized).toContain("Event for [address]");
    expect(serialized).toContain('"addressMap":{"[address]":"keyed value"}');
    expect(serialized).toContain(
      '"accounts":["[address]","account [address]"]',
    );
    expect(serialized).toContain("Breadcrumb [address]");
    expect(serialized).toContain("Route error [address]");
    expect(serialized).toContain("sentry.message.parameter.0");
    const logs = JSON.stringify(
      items.filter(([header]) => header.type === "log"),
    );
    expect(logs).toContain(
      '"[address]":{"value":"log attribute value","type":"string"}',
    );
    expect(logs).not.toContain(address);
  });
});
