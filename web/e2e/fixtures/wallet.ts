import { TEST_PRIVATE_KEY } from "@hemilabs/anvil-fork-setup/utils";
import { installMockWallet } from "@hemilabs/mock-wallet";
import { test as base } from "@playwright/test";
import {
  type Address,
  type EIP1193RequestFn,
  type Hex,
  type Transport,
  createTestClient,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { revert, setAutomine, snapshot } from "viem/actions";
import { mainnet } from "viem/chains";

import { ANVIL_URL } from "../anvil";

// An http transport that records the hash returned by every
// eth_sendRawTransaction it forwards. The mock wallet executes writes in Node
// (installMockWallet runs the wallet client behind page.exposeFunction), so the
// browser never makes this call and Playwright page routing can't observe it —
// tapping the wallet's own transport is the reliable way to learn which tx it
// sent. Reads (eth_call, eth_getLogs, …) pass through untouched.
function recordingTransport({
  failTxAt,
  txHashes,
  watchedAssets,
}: {
  failTxAt: Set<number>;
  txHashes: Hex[];
  watchedAssets: Address[];
}): Transport {
  const inner = http(ANVIL_URL);
  let sendCount = 0;
  return function recording(params) {
    const transport = inner(params);
    const request = async function (args: Parameters<EIP1193RequestFn>[0]) {
      if (args.method === "wallet_watchAsset") {
        const { options } = args.params as { options: { address: Address } };
        watchedAssets.push(options.address);
        return true;
      }
      if (
        args.method === "eth_sendRawTransaction" &&
        failTxAt.has(sendCount++)
      ) {
        throw new Error("User rejected the request.");
      }
      const result = await transport.request(args);
      if (args.method === "eth_sendRawTransaction") {
        txHashes.push(result as Hex);
      }
      return result;
    };
    return { ...transport, request: request as EIP1193RequestFn };
  };
}

type WalletFixtures = {
  // 0-based indexes of the wallet sends that must fail. Add to it in the test.
  failTxAt: Set<number>;
  // Hashes of the txs the mock wallet sent during the test, oldest first.
  walletTxHashes: Hex[];
  // Token addresses the app asked the wallet to watch, oldest first.
  walletWatchedAssets: Address[];
};

// `installMockWallet` injects an EIP-6963-announcing EIP-1193 provider into
// the page before the dApp scripts run. RainbowKit then sees the wallet via
// EIP-6963 and connects silently — no extension popup, no confirm clicks.
export const test = base.extend<WalletFixtures>({
  // eslint-disable-next-line no-empty-pattern
  async failTxAt({}, use) {
    await use(new Set());
  },
  async page({ failTxAt, page, walletTxHashes, walletWatchedAssets }, use) {
    await installMockWallet({
      account: privateKeyToAccount(TEST_PRIVATE_KEY),
      chain: mainnet,
      page,
      transports: {
        [mainnet.id]: recordingTransport({
          failTxAt,
          txHashes: walletTxHashes,
          watchedAssets: walletWatchedAssets,
        }),
      },
    });

    // The Cloudflare Worker (run by @cloudflare/vite-plugin) sets a
    // geo-restricted=1 cookie when request.cf.country is in the restricted
    // list. GitHub Actions runners are in the US (restricted), so the cookie
    // blocks all wallet actions. Monkey-patch the document.cookie getter so
    // isGeoRestricted() always reads "0" regardless of what the Worker set.
    // A simple `document.cookie = "geo-restricted=0; …"` write is unreliable
    // because the Secure flag on the server-set cookie may prevent a JS
    // override on HTTP localhost.
    await page.addInitScript(function () {
      const desc = Object.getOwnPropertyDescriptor(
        Document.prototype,
        "cookie",
      );
      if (!desc?.get) return;
      const originalGet = desc.get;
      desc.get = function () {
        return originalGet
          .call(this)
          .replace(/geo-restricted=1/g, "geo-restricted=0");
      };
      Object.defineProperty(Document.prototype, "cookie", desc);
    });

    await page.route("**/prices", (route) =>
      route.fulfill({ json: { prices: {} } }),
    );

    // VITE_VETRO_API_URL points at a fake localhost host (see playwright.config)
    await page.route("**/variable-stake/apy", (route) =>
      route.fulfill({ json: {} }),
    );
    await page.route("**/variable-stake/cost-basis/**", (route) =>
      route.fulfill({ json: {} }),
    );
    await page.route("**/variable-stake/exit-tickets/**", (route) =>
      route.fulfill({ json: [] }),
    );

    // The fork is started and funded once in globalSetup, then shared across
    // every test (workers: 1). Without isolation, on-chain mutations from one
    // test leak into the next — e.g. a redeem leaves the gateway allowance set,
    // so a later run skips the approval tx and the stepper jumps to "completed"
    // with no wallet interaction. Snapshot the funded baseline before the test
    // and revert after, so each test starts from the same chain state.
    // installMockWallet only injects scripts (no chain writes), so the snapshot
    // here still captures the clean funded state.
    const testClient = createTestClient({
      chain: mainnet,
      mode: "anvil",
      transport: http(ANVIL_URL),
    });
    const snapshotId = await snapshot(testClient);
    await use(page);
    await setAutomine(testClient, true);
    await revert(testClient, { id: snapshotId });
  },
  // Playwright requires the first fixture arg to be a destructuring pattern even
  // when the fixture has no dependencies, so the empty pattern is intentional.
  // eslint-disable-next-line no-empty-pattern
  async walletTxHashes({}, use) {
    await use([]);
  },
  // eslint-disable-next-line no-empty-pattern
  async walletWatchedAssets({}, use) {
    await use([]);
  },
});
