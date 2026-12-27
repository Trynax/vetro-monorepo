import { estimateFeesQueryOptions } from "@hemilabs/react-hooks/useEstimateFees";
import { tokenBalanceQueryKey } from "@hemilabs/react-hooks/useTokenBalance";
import { approvalRequired, encodeSend } from "@vetro-protocol/bridge/actions";
import { previewBridgeQueryKey } from "hooks/usePreviewBridge";
import { quoteOftQueryKey } from "hooks/useQuoteOft";
import { tokenPricesOptions } from "hooks/useTokenPrices";
import type { BridgeableToken } from "types";
import { createErc20SpendStateOverride } from "utils/erc20StateOverride";
import { type Address, type Client, parseEther, zeroAddress } from "viem";
import { estimateGas } from "viem/actions";
import { bsc, hemi, mainnet } from "viem/chains";
import { describe, expect, it, vi } from "vitest";

import { estimateApprovalGasUnits } from "../../src/fetchers/estimateApprovalGasUnits";
import { fetchBridgeNetworkFee } from "../../src/fetchers/fetchBridgeNetworkFee";
import { createTestQueryClient } from "../utils";

vi.mock("../../src/fetchers/estimateApprovalGasUnits", () => ({
  estimateApprovalGasUnits: vi.fn(),
}));

vi.mock("@vetro-protocol/bridge/actions", () => ({
  approvalRequired: vi.fn(),
  encodeSend: vi.fn().mockReturnValue("0x"),
}));

vi.mock("viem/actions", () => ({
  estimateGas: vi.fn(),
}));

vi.mock("utils/erc20StateOverride", () => ({
  createErc20SpendStateOverride: vi.fn().mockReturnValue([]),
}));

vi.mock("@hemilabs/react-hooks/useEstimateFees", () => ({
  estimateFeesQueryOptions: vi.fn().mockReturnValue({
    queryFn: () => 0n,
    queryKey: ["estimate-fees"],
  }),
}));

vi.mock("hooks/useTokenPrices", () => ({
  tokenPricesOptions: vi.fn().mockReturnValue({
    queryFn: () => ({}),
    queryKey: ["token-prices"],
  }),
}));

vi.mock("providers/web3Provider", () => ({
  config: {},
}));

const sourceChainId = mainnet.id;
const destinationChainId = hemi.id;
const oftAddress: Address = "0xFc8Acf5ef1E8839Ec94151740CfEd95D7E579Afb";

describe("fetchBridgeNetworkFee", function () {
  const mockOwner = zeroAddress;
  const mockRecipient = zeroAddress;
  const mockClient = {
    chain: mainnet,
  } as unknown as Client;
  // @ts-expect-error - only address and chainId are needed for these tests
  const mockToken = {
    address: zeroAddress,
    chainId: sourceChainId,
  } as BridgeableToken;

  function createPrepopulatedQueryClient({
    amountReceived = 99n,
    amountSent = amountReceived,
    balance = 1000n,
    chainId = sourceChainId,
    nativeFee = 5n,
  }: {
    amountReceived?: bigint;
    amountSent?: bigint;
    balance?: bigint;
    chainId?: number;
    nativeFee?: bigint;
  } = {}) {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(
      tokenBalanceQueryKey({ address: zeroAddress, chainId }, mockOwner),
      balance,
    );
    queryClient.setQueryData(
      previewBridgeQueryKey({
        amount: 100n,
        destinationChainId,
        oftAddress,
        recipient: mockRecipient,
        sourceChainId: chainId,
      }),
      { lzTokenFee: 0n, nativeFee },
    );
    queryClient.setQueryData(
      quoteOftQueryKey({
        amount: 100n,
        destinationChainId,
        oftAddress,
        sourceChainId: chainId,
      }),
      { amountReceived, amountSent },
    );
    return queryClient;
  }

  function mockNetworkFeeAndPrices({
    networkFeeWei,
    prices,
  }: {
    networkFeeWei: bigint;
    prices: Record<string, string>;
  }) {
    vi.mocked(estimateFeesQueryOptions).mockReturnValue({
      queryFn: () => networkFeeWei,
      queryKey: ["estimate-fees"],
    } as never);
    vi.mocked(tokenPricesOptions).mockReturnValue({
      queryFn: () => prices,
      queryKey: ["token-prices"],
    } as never);
  }

  it("returns USD from approval and send gas when approval is required", async function () {
    const approvalGas = 46_000n;
    const sendGas = 250_000n;
    const networkFeeWei = parseEther("0.01");
    const queryClient = createPrepopulatedQueryClient({ amountSent: 98n });

    vi.mocked(approvalRequired).mockResolvedValue(true);
    vi.mocked(estimateApprovalGasUnits).mockResolvedValue(approvalGas);
    vi.mocked(estimateGas).mockResolvedValue(sendGas);
    mockNetworkFeeAndPrices({
      networkFeeWei,
      prices: { ETH: "2000" },
    });

    const result = await fetchBridgeNetworkFee({
      amount: 100n,
      approveAmount: 100n,
      client: mockClient,
      destinationChainId,
      oftAddress,
      owner: mockOwner,
      queryClient,
      recipient: mockRecipient,
      sourceChainId,
      sourceToken: mockToken,
    });

    // 0.01 ETH * $2000 = $20
    expect(result).toBeCloseTo(20);
    expect(estimateApprovalGasUnits).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ amount: 98n, approveAmount: 100n }),
    );
    expect(estimateFeesQueryOptions).toHaveBeenCalledWith(
      expect.objectContaining({ gasUnits: approvalGas + sendGas }),
    );
  });

  it("skips approval gas when approval is not required", async function () {
    const sendGas = 200_000n;
    const networkFeeWei = parseEther("0.01");
    const queryClient = createPrepopulatedQueryClient();

    vi.mocked(approvalRequired).mockResolvedValue(false);
    vi.mocked(estimateGas).mockResolvedValue(sendGas);
    mockNetworkFeeAndPrices({
      networkFeeWei,
      prices: { ETH: "2000" },
    });

    const result = await fetchBridgeNetworkFee({
      amount: 100n,
      approveAmount: undefined,
      client: mockClient,
      destinationChainId,
      oftAddress,
      owner: mockOwner,
      queryClient,
      recipient: mockRecipient,
      sourceChainId,
      sourceToken: mockToken,
    });

    expect(result).toBeCloseTo(20);
    expect(estimateApprovalGasUnits).not.toHaveBeenCalled();
    expect(estimateFeesQueryOptions).toHaveBeenCalledWith(
      expect.objectContaining({ gasUnits: sendGas }),
    );
  });

  it("builds the send tx from the LayerZero fee and the OFT-quoted received amount", async function () {
    const amountReceived = 97n;
    const nativeFee = 12_345n;
    const queryClient = createPrepopulatedQueryClient({
      amountReceived,
      nativeFee,
    });

    vi.mocked(approvalRequired).mockResolvedValue(false);
    vi.mocked(estimateGas).mockResolvedValue(180_000n);
    mockNetworkFeeAndPrices({
      networkFeeWei: 0n,
      prices: { ETH: "2000" },
    });

    await fetchBridgeNetworkFee({
      amount: 100n,
      approveAmount: undefined,
      client: mockClient,
      destinationChainId,
      oftAddress,
      owner: mockOwner,
      queryClient,
      recipient: mockRecipient,
      sourceChainId,
      sourceToken: mockToken,
    });

    expect(encodeSend).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 100n,
        fee: { lzTokenFee: 0n, nativeFee },
        minAmount: amountReceived,
      }),
    );
    expect(estimateGas).toHaveBeenCalledWith(
      mockClient,
      expect.objectContaining({ to: oftAddress, value: nativeFee }),
    );
  });

  it("prices in BNB on BSC source chain", async function () {
    const sendGas = 200_000n;
    const networkFeeWei = parseEther("0.01");
    const queryClient = createPrepopulatedQueryClient({ chainId: bsc.id });
    // @ts-expect-error - only address and chainId are needed for these tests
    const bscToken = {
      address: zeroAddress,
      chainId: bsc.id,
    } as BridgeableToken;

    vi.mocked(approvalRequired).mockResolvedValue(false);
    vi.mocked(estimateGas).mockResolvedValue(sendGas);
    mockNetworkFeeAndPrices({
      networkFeeWei,
      prices: { BNB: "300", ETH: "2000" },
    });

    const bscClient = { chain: bsc } as unknown as Client;
    const result = await fetchBridgeNetworkFee({
      amount: 100n,
      approveAmount: undefined,
      client: bscClient,
      destinationChainId,
      oftAddress,
      owner: mockOwner,
      queryClient,
      recipient: mockRecipient,
      sourceChainId: bsc.id,
      sourceToken: bscToken,
    });

    // 0.01 BNB * $300 = $3
    expect(result).toBeCloseTo(3);
  });

  it("estimates with the balance overridden when the amount exceeds the balance", async function () {
    const sendGas = 200_000n;
    const networkFeeWei = parseEther("0.01");
    const queryClient = createPrepopulatedQueryClient({ balance: 50n });
    const stateOverride = [{ address: zeroAddress, stateDiff: [] }];

    vi.mocked(approvalRequired).mockResolvedValue(false);
    vi.mocked(estimateGas).mockResolvedValue(sendGas);
    vi.mocked(createErc20SpendStateOverride).mockReturnValueOnce(stateOverride);
    mockNetworkFeeAndPrices({ networkFeeWei, prices: { ETH: "2000" } });

    const result = await fetchBridgeNetworkFee({
      amount: 100n,
      approveAmount: undefined,
      client: mockClient,
      destinationChainId,
      oftAddress,
      owner: mockOwner,
      queryClient,
      recipient: mockRecipient,
      sourceChainId,
      sourceToken: mockToken,
    });

    // 0.01 ETH * $2000 = $20
    expect(result).toBeCloseTo(20);
    expect(createErc20SpendStateOverride).toHaveBeenCalledWith({
      amount: 100n,
      balance: 50n,
      owner: mockOwner,
      spender: oftAddress,
      token: mockToken,
    });
    expect(vi.mocked(estimateGas).mock.lastCall?.[1].stateOverride).toBe(
      stateOverride,
    );
  });
});
