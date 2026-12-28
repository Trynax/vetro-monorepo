import { oftAbi } from "@vetro-protocol/bridge";
import type { FlowSnapshot, TxStepState, Visit } from "@vetro-protocol/tx-flow";
import {
  encodeAbiParameters,
  encodeEventTopics,
  erc20Abi,
  padHex,
  type Transaction,
  type TransactionReceipt,
} from "viem";
import { describe, expect, it } from "vitest";

import {
  getBridgeFlowStatus,
  getBridgeOutput,
  getClaimFlowStatus,
  getClaimVaultStatuses,
  getDepositFlowStatus,
  getFailureKind,
  getPrepareError,
  getReceivedOutput,
  getRedeemFlowStatus,
  getRedeemOutput,
  getRequestRedeemFlowStatus,
  getStakeDisplay,
  getStakeStep,
  getWithdrawStep,
  hasOnChainProgress,
  isSlow,
  showApproveStep,
} from "../../src/flows/status";

const hash = `0x${"a".repeat(64)}` as const;
const receipt = {
  status: "success",
  transactionHash: hash,
} as TransactionReceipt;

const states = {
  cancelled: { hash, receipt, status: "cancelled" },
  failed: { error: new Error("x"), phase: "sign", status: "failed" },
  "failed-prepare": {
    error: new Error("x"),
    phase: "prepare",
    status: "failed",
  },
  idle: { status: "idle" },
  lost: { error: new Error("x"), hash, status: "lost" },
  pending: { hash, history: [], since: 1, status: "pending" },
  preparing: { status: "preparing" },
  rejected: { error: new Error("x"), status: "rejected" },
  replaced: {
    hash,
    receipt,
    status: "replaced",
    transaction: {} as Transaction,
  },
  reverted: { hash, receipt, status: "reverted" },
  signing: { status: "signing" },
  skipped: { status: "skipped" },
  succeeded: { hash, receipt, status: "succeeded" },
} satisfies Record<string, TxStepState>;

type StateName = keyof typeof states;

const failureStates: StateName[] = [
  "cancelled",
  "failed",
  "lost",
  "rejected",
  "replaced",
  "reverted",
];

const create = function (
  steps: [string, StateName][],
  status: FlowSnapshot["status"] = "running",
): FlowSnapshot {
  const counts: Record<string, number> = {};
  const path: Visit[] = steps.map(function ([stepId, name]) {
    const n = counts[stepId] ?? 0;
    counts[stepId] = n + 1;
    return { key: `${stepId}#${n}`, kind: "tx", state: states[name], stepId };
  });
  const base = {
    account: "0x0000000000000000000000000000000000000001" as const,
    chainId: 1,
    flowId: "f",
    input: {},
    path,
    results: {},
    type: "t",
  };
  if (status === "succeeded") {
    return { ...base, status };
  }
  const current = path.at(-1)!.key;
  return status === "paused"
    ? { ...base, current, retry: "resend", status }
    : { ...base, current, status };
};

describe("getDepositFlowStatus", function () {
  it.each<[[string, StateName][], boolean, string]>([
    [[["approve", "idle"]], true, "approving"],
    [[["approve", "idle"]], false, "deposit-ready"],
    [[["approve", "preparing"]], true, "approving"],
    [[["approve", "preparing"]], false, "deposit-ready"],
    [[["approve", "signing"]], false, "approving"],
    [[["approve", "pending"]], false, "approving"],
    [
      [
        ["approve", "skipped"],
        ["deposit", "idle"],
      ],
      true,
      "deposit-ready",
    ],
    [
      [
        ["approve", "succeeded"],
        ["deposit", "idle"],
      ],
      true,
      "approved",
    ],
    [
      [
        ["approve", "succeeded"],
        ["deposit", "preparing"],
      ],
      true,
      "approved",
    ],
    [
      [
        ["approve", "succeeded"],
        ["deposit", "signing"],
      ],
      true,
      "deposit-ready",
    ],
    [
      [
        ["approve", "skipped"],
        ["deposit", "pending"],
      ],
      false,
      "depositing",
    ],
    [
      [
        ["approve", "skipped"],
        ["deposit", "succeeded"],
        ["stake-approve", "idle"],
      ],
      false,
      "deposited",
    ],
    [
      [
        ["approve", "skipped"],
        ["deposit", "succeeded"],
        ["stake-approve", "skipped"],
        ["stake", "rejected"],
      ],
      false,
      "deposited",
    ],
  ])(
    "maps %j (startedWithApproval %s) to %s",
    function (steps, startedWithApproval, expected) {
      expect(getDepositFlowStatus(create(steps), { startedWithApproval })).toBe(
        expected,
      );
    },
  );

  it.each(failureStates)(
    "maps an approve that is %s to approve-error",
    function (name) {
      expect(
        getDepositFlowStatus(create([["approve", name]], "paused"), {
          startedWithApproval: true,
        }),
      ).toBe("approve-error");
    },
  );

  it.each(failureStates)(
    "maps a deposit that is %s to deposit-error",
    function (name) {
      expect(
        getDepositFlowStatus(
          create(
            [
              ["approve", "skipped"],
              ["deposit", name],
            ],
            "paused",
          ),
          { startedWithApproval: false },
        ),
      ).toBe("deposit-error");
    },
  );

  it("maps a succeeded flow to deposited", function () {
    expect(
      getDepositFlowStatus(
        create(
          [
            ["approve", "skipped"],
            ["deposit", "succeeded"],
          ],
          "succeeded",
        ),
        { startedWithApproval: false },
      ),
    ).toBe("deposited");
  });
});

describe("hasOnChainProgress with a confirmed approval", function () {
  it("keeps a flow whose approval succeeded and whose deposit was cancelled", function () {
    expect(
      hasOnChainProgress(
        create(
          [
            ["approve", "succeeded"],
            ["deposit", "cancelled"],
          ],
          "paused",
        ),
      ),
    ).toBe(true);
  });
});

describe("getDepositFlowStatus while the approve prepares", function () {
  it.each<[StateName, boolean, string]>([
    ["preparing", true, "approving"],
    ["preparing", false, "deposit-ready"],
    ["failed-prepare", true, "approve-error"],
    ["failed-prepare", false, "deposit-error"],
    ["failed", true, "approve-error"],
  ])(
    "maps an approve that is %s (startedWithApproval %s) to %s",
    function (name, startedWithApproval, expected) {
      expect(
        getDepositFlowStatus(create([["approve", name]]), {
          startedWithApproval,
        }),
      ).toBe(expected);
    },
  );
});

describe("showApproveStep", function () {
  it("is false when the approve was skipped, even if the form expected one", function () {
    expect(
      showApproveStep(
        create([
          ["approve", "skipped"],
          ["deposit", "idle"],
        ]),
        {
          startedWithApproval: true,
        },
      ),
    ).toBe(false);
  });

  it.each<[StateName, boolean]>([
    ["idle", true],
    ["preparing", false],
    ["failed-prepare", true],
    ["failed-prepare", false],
  ])(
    "follows the form when the approve is %s",
    function (name, startedWithApproval) {
      expect(
        showApproveStep(create([["approve", name]]), { startedWithApproval }),
      ).toBe(startedWithApproval);
    },
  );

  it("is true when the approve opened the wallet", function () {
    expect(
      showApproveStep(create([["approve", "signing"]]), {
        startedWithApproval: false,
      }),
    ).toBe(true);
  });

  it("follows the form while the approve prepares, and is false for a queued redeem", function () {
    expect(
      showApproveStep(create([["approve", "preparing"]]), {
        startedWithApproval: true,
      }),
    ).toBe(true);
    expect(
      showApproveStep(
        create([
          ["approve", "skipped"],
          ["redeem", "idle"],
        ]),
        {
          startedWithApproval: true,
        },
      ),
    ).toBe(false);
  });
});

describe("getStakeStep and getStakeDisplay", function () {
  const minted: [string, StateName][] = [
    ["approve", "skipped"],
    ["deposit", "succeeded"],
  ];

  it.each<[[string, StateName][], string]>([
    [[["approve", "idle"]], "idle"],
    [
      [
        ["approve", "skipped"],
        ["deposit", "pending"],
      ],
      "idle",
    ],
    [[...minted, ["stake-approve", "idle"]], "idle"],
    [[...minted, ["stake-approve", "preparing"]], "idle"],
    [[...minted, ["stake-approve", "signing"]], "approving"],
    [[...minted, ["stake-approve", "pending"]], "approving"],
    [[...minted, ["stake-approve", "rejected"]], "approve-failed"],
    [
      [...minted, ["stake-approve", "succeeded"], ["stake", "idle"]],
      "approved",
    ],
    [
      [...minted, ["stake-approve", "succeeded"], ["stake", "signing"]],
      "approved",
    ],
    [[...minted, ["stake-approve", "skipped"], ["stake", "signing"]], "idle"],
    [
      [...minted, ["stake-approve", "skipped"], ["stake", "pending"]],
      "depositing",
    ],
    [
      [...minted, ["stake-approve", "skipped"], ["stake", "reverted"]],
      "deposit-failed",
    ],
  ])("maps %j to %s", function (steps, expected) {
    expect(getStakeStep(create(steps))).toBe(expected);
  });

  it("maps a succeeded flow with a stake to completed", function () {
    expect(
      getStakeStep(
        create(
          [...minted, ["stake-approve", "skipped"], ["stake", "succeeded"]],
          "succeeded",
        ),
      ),
    ).toBe("completed");
  });

  it.each<
    [
      StateName | undefined,
      boolean,
      { approvalCompleted: boolean; needsApproval: boolean },
    ]
  >([
    [undefined, true, { approvalCompleted: false, needsApproval: true }],
    [undefined, false, { approvalCompleted: false, needsApproval: false }],
    ["skipped", true, { approvalCompleted: false, needsApproval: false }],
    ["pending", false, { approvalCompleted: false, needsApproval: true }],
    ["rejected", false, { approvalCompleted: false, needsApproval: true }],
    ["failed", false, { approvalCompleted: false, needsApproval: true }],
    ["succeeded", false, { approvalCompleted: true, needsApproval: true }],
  ])(
    "shows the stake approve %s (form %s) as %j",
    function (name, needsApproval, expected) {
      const steps: [string, StateName][] = name
        ? [...minted, ["stake-approve", name]]
        : minted;
      expect(getStakeDisplay(create(steps), { needsApproval })).toEqual(
        expected,
      );
    },
  );
});

describe("getRedeemFlowStatus", function () {
  it.each<[[string, StateName][], boolean, string]>([
    [[["approve", "preparing"]], true, "approving"],
    [[["approve", "preparing"]], false, "redeem-ready"],
    [[["approve", "pending"]], false, "approving"],
    [
      [
        ["approve", "skipped"],
        ["redeem", "idle"],
      ],
      false,
      "redeem-ready",
    ],
    [
      [
        ["approve", "succeeded"],
        ["redeem", "idle"],
      ],
      true,
      "approved",
    ],
    [
      [
        ["approve", "skipped"],
        ["redeem", "pending"],
      ],
      false,
      "redeeming",
    ],
    [
      [
        ["approve", "skipped"],
        ["redeem", "lost"],
      ],
      false,
      "redeem-error",
    ],
    [[["approve", "rejected"]], true, "approve-error"],
  ])(
    "maps %j (startedWithApproval %s) to %s",
    function (steps, startedWithApproval, expected) {
      expect(getRedeemFlowStatus(create(steps), { startedWithApproval })).toBe(
        expected,
      );
    },
  );

  it.each<[boolean, string]>([
    [true, "approve-error"],
    [false, "redeem-error"],
  ])(
    "maps an approve that failed to prepare (startedWithApproval %s) to %s",
    function (startedWithApproval, expected) {
      expect(
        getRedeemFlowStatus(create([["approve", "failed-prepare"]], "paused"), {
          startedWithApproval,
        }),
      ).toBe(expected);
    },
  );

  it("maps a succeeded flow to redeemed", function () {
    expect(
      getRedeemFlowStatus(
        create(
          [
            ["approve", "skipped"],
            ["redeem", "succeeded"],
          ],
          "succeeded",
        ),
        {
          startedWithApproval: false,
        },
      ),
    ).toBe("redeemed");
  });
});

describe("getRequestRedeemFlowStatus", function () {
  it.each<[[string, StateName][], string]>([
    [[["approve", "pending"]], "approving"],
    [
      [
        ["approve", "succeeded"],
        ["request", "idle"],
      ],
      "approved",
    ],
    [
      [
        ["approve", "skipped"],
        ["request", "signing"],
      ],
      "request-redeem-ready",
    ],
    [
      [
        ["approve", "skipped"],
        ["request", "pending"],
      ],
      "request-redeeming",
    ],
    [
      [
        ["approve", "skipped"],
        ["request", "reverted"],
      ],
      "request-redeem-error",
    ],
  ])("maps %j to %s", function (steps, expected) {
    expect(
      getRequestRedeemFlowStatus(create(steps), { startedWithApproval: true }),
    ).toBe(expected);
  });
});

describe("getClaimFlowStatus", function () {
  it.each<[[string, StateName][], string]>([
    [[["approve", "preparing"]], "redeeming"],
    [
      [
        ["approve", "skipped"],
        ["redeem", "signing"],
      ],
      "redeeming",
    ],
    [
      [
        ["approve", "skipped"],
        ["redeem", "pending"],
      ],
      "redeeming",
    ],
    [
      [
        ["approve", "skipped"],
        ["redeem", "rejected"],
      ],
      "redeem-error",
    ],
  ])("maps %j to %s", function (steps, expected) {
    expect(getClaimFlowStatus(create(steps))).toBe(expected);
  });

  it("maps a succeeded flow to redeemed", function () {
    expect(
      getClaimFlowStatus(
        create(
          [
            ["approve", "skipped"],
            ["redeem", "succeeded"],
          ],
          "succeeded",
        ),
      ),
    ).toBe("redeemed");
  });
});

const withGate = function (
  snapshot: FlowSnapshot,
  state: Extract<Visit, { kind: "gate" }>["state"],
): FlowSnapshot {
  const path: Visit[] = snapshot.path.map((visit) =>
    visit.stepId === "cooldown"
      ? { key: visit.key, kind: "gate", state, stepId: "cooldown" }
      : visit,
  );
  return { ...snapshot, path };
};

const completedGate = { status: "completed" } as const;

describe("getWithdrawStep", function () {
  it.each<[[string, StateName][], string]>([
    [[["request", "signing"]], "idle"],
    [[["request", "pending"]], "requesting"],
    [[["request", "rejected"]], "request-failed"],
    [
      [
        ["request", "skipped"],
        ["withdraw", "pending"],
      ],
      "withdrawing",
    ],
    [
      [
        ["request", "skipped"],
        ["withdraw", "reverted"],
      ],
      "failed",
    ],
    [[["claim", "signing"]], "claim-ready"],
    [[["claim", "pending"]], "claiming"],
    [[["claim", "rejected"]], "claim-failed"],
  ])("maps the visits %j to %s", function (steps, expected) {
    expect(getWithdrawStep(create(steps))).toBe(expected);
  });

  it.each<[Extract<Visit, { kind: "gate" }>["state"], string]>([
    [{ since: 1, status: "waiting" }, "cooldown"],
    [
      { error: new Error("x"), phase: "prepare", status: "failed" },
      "cooldown-failed",
    ],
  ])("maps a cooldown visit %j to %s", function (state, expected) {
    const snapshot = create([
      ["request", "succeeded"],
      ["cooldown", "idle"],
    ]);
    expect(getWithdrawStep(withGate(snapshot, state))).toBe(expected);
  });

  it("maps a succeeded flow to completed", function () {
    expect(getWithdrawStep(create([["claim", "succeeded"]], "succeeded"))).toBe(
      "completed",
    );
  });
});

describe("hasOnChainProgress with a gate", function () {
  it.each<[StateName, boolean]>([
    ["rejected", false],
    ["failed-prepare", false],
    ["lost", true],
  ])(
    "counts only the visits after the completed gate (claim %s: %s)",
    function (claim, expected) {
      const snapshot = create(
        [
          ["request", "succeeded"],
          ["cooldown", "idle"],
          ["claim", claim],
        ],
        "paused",
      );
      expect(hasOnChainProgress(withGate(snapshot, completedGate))).toBe(
        expected,
      );
    },
  );

  it.each<[string, Extract<Visit, { kind: "gate" }>["state"]]>([
    ["waiting", { since: 1, status: "waiting" }],
    ["failed", { error: new Error("x"), phase: "prepare", status: "failed" }],
  ])(
    "counts the request before a gate that is not completed (gate %s)",
    function (_, state) {
      const snapshot = create(
        [
          ["request", "succeeded"],
          ["cooldown", "idle"],
        ],
        "paused",
      );
      expect(hasOnChainProgress(withGate(snapshot, state))).toBe(true);
    },
  );
});

describe("getPrepareError", function () {
  it("returns the error of a paused flow whose current step failed to prepare", function () {
    expect(
      getPrepareError(create([["request", "failed-prepare"]], "paused")),
    ).toBe(states["failed-prepare"].error);
    expect(
      getPrepareError(create([["request", "failed"]], "paused")),
    ).toBeUndefined();
  });
});

describe("getClaimVaultStatuses", function () {
  it("maps each claim visit to the status of its vault", function () {
    expect(
      getClaimVaultStatuses(
        create([
          ["claim", "succeeded"],
          ["claim", "pending"],
        ]),
        3,
      ),
    ).toEqual(["completed", "claiming", "pending"]);
  });

  it("maps a failed visit to failed and keeps the vaults after it pending", function () {
    expect(
      getClaimVaultStatuses(
        create(
          [
            ["claim", "succeeded"],
            ["claim", "rejected"],
          ],
          "paused",
        ),
        3,
      ),
    ).toEqual(["completed", "failed", "pending"]);
  });
});

describe("flow helpers", function () {
  it.each<[StateName, boolean]>([
    ["idle", false],
    ["preparing", false],
    ["signing", false],
    ["rejected", false],
    ["failed", false],
    ["pending", true],
    ["reverted", false],
    ["cancelled", false],
    ["lost", true],
    ["succeeded", true],
  ])("hasOnChainProgress for a deposit in %s is %s", function (name, expected) {
    expect(
      hasOnChainProgress(
        create([
          ["approve", "skipped"],
          ["deposit", name],
        ]),
      ),
    ).toBe(expected);
  });

  it("isSlow is true for a pending visit of a running flow from 60 s after since", function () {
    const pending = create([["deposit", "pending"]]);
    expect(isSlow({ now: 60_000, snapshot: pending })).toBe(false);
    expect(isSlow({ now: 60_001, snapshot: pending })).toBe(true);
    expect(
      isSlow({
        now: 60_001,
        snapshot: create([["deposit", "pending"]], "paused"),
      }),
    ).toBe(false);
    expect(
      isSlow({ now: 60_001, snapshot: create([["deposit", "signing"]]) }),
    ).toBe(false);
  });

  it.each<[StateName, string | undefined]>([
    ["cancelled", "cancelled"],
    ["lost", "lost"],
    ["reverted", undefined],
    ["rejected", undefined],
  ])("getFailureKind of %s is %s", function (name, expected) {
    expect(getFailureKind(create([["deposit", name]], "paused"))).toBe(
      expected,
    );
  });
});

describe("the output of a flow", function () {
  const receiver = "0x0000000000000000000000000000000000000003";
  const tokenOut = "0x0000000000000000000000000000000000000004";

  const transferLog = (value: bigint) =>
    ({
      address: tokenOut,
      data: encodeAbiParameters([{ type: "uint256" }], [value]),
      topics: encodeEventTopics({
        abi: erc20Abi,
        args: { from: tokenOut, to: receiver },
        eventName: "Transfer",
      }),
    }) as unknown as TransactionReceipt["logs"][number];

  const withReceipt = function (snapshot: FlowSnapshot, value: bigint) {
    const visit = snapshot.path.at(-1)!;
    visit.state = {
      hash,
      receipt: { ...receipt, logs: [transferLog(value)] },
      status: "succeeded",
    };
    return snapshot;
  };

  const redeemSnapshot = ({
    preview,
    snapshot,
  }: {
    preview: bigint | undefined;
    snapshot: FlowSnapshot;
  }) =>
    ({
      ...snapshot,
      input: { receiver, tokenOut },
      results: { redeem: { minAmountOut: 1n, preview } },
    }) as unknown as Parameters<typeof getRedeemOutput>[0];

  it("reads the received amount from the receipt of a succeeded step", function () {
    const snapshot = withReceipt(create([["redeem", "succeeded"]]), 1_480n);
    expect(
      getReceivedOutput({
        receiver,
        snapshot,
        stepId: "redeem",
        token: tokenOut,
      }),
    ).toBe(1_480n);
  });

  it("reads no received amount while the step is pending", function () {
    expect(
      getReceivedOutput({
        receiver,
        snapshot: create([["redeem", "pending"]]),
        stepId: "redeem",
        token: tokenOut,
      }),
    ).toBeUndefined();
  });

  it("shows the received amount of a redeem over its quote", function () {
    const snapshot = withReceipt(create([["redeem", "succeeded"]]), 1_480n);
    expect(getRedeemOutput(redeemSnapshot({ preview: 1_500n, snapshot }))).toBe(
      1_480n,
    );
  });

  it("shows the quote of the last retry while the redeem is pending", function () {
    const snapshot = create([["redeem", "pending"]]);
    expect(getRedeemOutput(redeemSnapshot({ preview: 1_500n, snapshot }))).toBe(
      1_500n,
    );
  });

  it("shows no redeem output before a retry quotes again", function () {
    const snapshot = create([["redeem", "pending"]]);
    expect(
      getRedeemOutput(redeemSnapshot({ preview: undefined, snapshot })),
    ).toBeUndefined();
  });
});

describe("getBridgeOutput", function () {
  const account = "0x0000000000000000000000000000000000000003";
  const oft = "0x0000000000000000000000000000000000000004";

  const oftSentLog = {
    address: oft,
    data: encodeAbiParameters(
      [{ type: "uint32" }, { type: "uint256" }, { type: "uint256" }],
      [30329, 1_600n, 1_520n],
    ),
    topics: encodeEventTopics({
      abi: oftAbi,
      args: { fromAddress: account, guid: padHex("0x1", { size: 32 }) },
      eventName: "OFTSent",
    }),
  } as unknown as TransactionReceipt["logs"][number];

  const bridgeSnapshot = (snapshot: FlowSnapshot, results: object) =>
    ({
      ...snapshot,
      account,
      input: { address: oft },
      results,
    }) as unknown as Parameters<typeof getBridgeOutput>[0];

  it("shows the received amount of the receipt over the quote", function () {
    const snapshot = create([["send", "succeeded"]], "succeeded");
    snapshot.path.at(-1)!.state = {
      hash,
      receipt: { ...receipt, logs: [oftSentLog] },
      status: "succeeded",
    };
    expect(
      getBridgeOutput(bridgeSnapshot(snapshot, { send: { preview: 1_500n } })),
    ).toBe(1_520n);
  });

  it.each([
    [
      "the quote of the send",
      { approve: { preview: 1_400n }, send: { preview: 1_500n } },
      1_500n,
    ],
    [
      "the quote of the approval before the send has one",
      { approve: { preview: 1_400n } },
      1_400n,
    ],
    ["nothing before a retry quotes again", { send: {} }, undefined],
  ])("shows %s while the send is pending", function (_, results, expected) {
    const snapshot = create([["send", "pending"]]);
    expect(getBridgeOutput(bridgeSnapshot(snapshot, results))).toBe(expected);
  });
});

describe("getBridgeFlowStatus", function () {
  it.each<[[string, StateName][], boolean, string]>([
    [[["approve", "idle"]], true, "approving"],
    [[["approve", "idle"]], false, "send-ready"],
    [[["approve", "pending"]], true, "approving"],
    [[["approve", "rejected"]], true, "approve-error"],
    [
      [
        ["approve", "succeeded"],
        ["send", "idle"],
      ],
      true,
      "approved",
    ],
    [
      [
        ["approve", "skipped"],
        ["send", "signing"],
      ],
      false,
      "send-ready",
    ],
    [
      [
        ["approve", "skipped"],
        ["send", "pending"],
      ],
      false,
      "sending",
    ],
    [
      [
        ["approve", "skipped"],
        ["send", "failed-prepare"],
      ],
      false,
      "send-error",
    ],
    [
      [
        ["approve", "skipped"],
        ["send", "reverted"],
      ],
      false,
      "send-error",
    ],
  ])(
    "maps the visits %j with startedWithApproval %s to %s",
    function (steps, startedWithApproval, expected) {
      expect(
        getBridgeFlowStatus(create(steps, "paused"), { startedWithApproval }),
      ).toBe(expected);
    },
  );

  it("maps a succeeded flow to sent", function () {
    const snapshot = create(
      [
        ["approve", "skipped"],
        ["send", "succeeded"],
      ],
      "succeeded",
    );
    expect(getBridgeFlowStatus(snapshot, { startedWithApproval: false })).toBe(
      "sent",
    );
  });
});
