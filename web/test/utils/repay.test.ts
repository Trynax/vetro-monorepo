import { AccrualPosition, type Market } from "@morpho-org/blue-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  getEffectiveRepaymentAssets,
  getMaxRepayable,
  getRepayApprovalAmount,
  getRepayShares,
  isFullMaxRepayment,
  repayCachedPosition,
} from "../../src/utils/repay";

describe("isFullMaxRepayment", function () {
  it("recognizes MAX when it covers the full debt", function () {
    expect(
      isFullMaxRepayment({
        currentBorrowAssets: 1000n,
        maxRepayable: 1000n,
      }),
    ).toBe(true);
  });

  it("does not treat a wallet-limited MAX as a full repayment", function () {
    expect(
      isFullMaxRepayment({
        currentBorrowAssets: 1000n,
        maxRepayable: 999n,
      }),
    ).toBe(false);
  });
});

describe("getRepayShares", function () {
  const repayment = {
    borrowAssets: 1000n,
    borrowShares: 500n,
    isMaxRepayment: true,
    loanTokenBalance: 1001n,
  };

  it("returns the borrow shares for a full repayment", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 1000n,
      }),
    ).toBe(repayment.borrowShares);
  });

  it("keeps a partial repayment asset-based", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 995n,
        isMaxRepayment: false,
      }),
    ).toBeUndefined();
  });

  it("keeps a manually entered full amount asset-based", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 1000n,
        isMaxRepayment: false,
      }),
    ).toBeUndefined();
  });

  it("keeps repayment asset-based when the balance does not cover the buffer", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 1000n,
        loanTokenBalance: 1000n,
      }),
    ).toBeUndefined();
  });

  it("does not use shares when the wallet cannot cover the debt", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 1000n,
        loanTokenBalance: 999n,
      }),
    ).toBeUndefined();
  });

  it("keeps MAX on the share path when interest increases the debt", function () {
    expect(
      getRepayShares({
        ...repayment,
        amount: 1000n,
        borrowAssets: 1001n,
        loanTokenBalance: 1002n,
      }),
    ).toBe(repayment.borrowShares);
  });

  it("keeps a wallet-limited MAX asset-based after a debt refetch", function () {
    const isFullMaxRepaymentAtClick = isFullMaxRepayment({
      currentBorrowAssets: 1000n,
      maxRepayable: 999n,
    });

    expect(
      getRepayShares({
        ...repayment,
        amount: 999n,
        borrowAssets: 999n,
        isMaxRepayment: isFullMaxRepaymentAtClick,
        loanTokenBalance: 999n,
      }),
    ).toBeUndefined();
  });
});

describe("getRepayApprovalAmount", function () {
  it("uses the input amount for an asset-based repayment", function () {
    expect(
      getRepayApprovalAmount({
        amount: 100n,
        shares: undefined,
      }),
    ).toBe(100n);
  });

  it("adds a small buffer for a share-based repayment", function () {
    expect(
      getRepayApprovalAmount({
        amount: 1000n,
        shares: 500n,
      }),
    ).toBe(1001n);
  });
});

describe("getEffectiveRepaymentAssets", function () {
  it("caps repayment assets at the cached total borrow assets", function () {
    expect(
      getEffectiveRepaymentAssets({
        assets: 1001n,
        totalBorrowAssets: 1000n,
      }),
    ).toBe(1000n);
  });

  it("keeps repayment assets below the cached total unchanged", function () {
    expect(
      getEffectiveRepaymentAssets({
        assets: 900n,
        totalBorrowAssets: 1000n,
      }),
    ).toBe(900n);
  });
});

describe("repayCachedPosition", function () {
  it("uses event shares when cached interest makes the asset amount too large", function () {
    const position = new AccrualPosition(
      {
        borrowShares: 100n,
        collateral: 0n,
        supplyShares: 0n,
        user: "0x0000000000000000000000000000000000000001",
      },
      {
        fee: 0n,
        lastUpdate: 0n,
        params: {
          collateralToken: "0x0000000000000000000000000000000000000002",
          irm: "0x0000000000000000000000000000000000000003",
          lltv: 0n,
          loanToken: "0x0000000000000000000000000000000000000004",
          oracle: "0x0000000000000000000000000000000000000005",
        },
        price: 0n,
        totalBorrowAssets: 110n,
        totalBorrowShares: 100n,
        totalSupplyAssets: 1000n,
        totalSupplyShares: 1000n,
      },
    );

    expect(() => position.repay(120n, 0n)).toThrow();
    expect(repayCachedPosition(position, 100n)?.borrowShares).toBe(0n);
  });
});

describe("getMaxRepayable", function () {
  it("uses the market repayment capacity", function () {
    const getRepayCapacityLimit = vi.fn().mockReturnValue({ value: 900n });

    expect(
      getMaxRepayable({
        borrowShares: 500n,
        loanTokenBalance: 1000n,
        market: { getRepayCapacityLimit } as unknown as Market,
      }),
    ).toBe(900n);
    expect(getRepayCapacityLimit).toHaveBeenCalledWith(500n, 1000n);
  });

  it("waits for the repayment data before enabling MAX", function () {
    expect(
      getMaxRepayable({
        borrowShares: undefined,
        loanTokenBalance: 1000n,
        market: undefined,
      }),
    ).toBeUndefined();
  });
});
