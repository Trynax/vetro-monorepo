import { TEST_ADDRESS } from "@hemilabs/anvil-fork-setup/utils";
import { gatewayAddresses } from "@vetro-protocol/gateway";
import { getTreasury } from "@vetro-protocol/gateway/actions";
import {
  type Address,
  createTestClient,
  type Hash,
  http,
  parseEther,
} from "viem";
import {
  getTransaction,
  impersonateAccount,
  mine,
  sendTransaction,
  setAutomine,
  setBalance,
  stopImpersonatingAccount,
  writeContract,
} from "viem/actions";
import { mainnet } from "viem/chains";
import { defaultAdmin } from "viem-oz-access-control/actions";

import { treasuryWriteAbi } from "../scripts/tokenActive.ts";

import {
  ANVIL_URL,
  createEthereumClient,
  createTestWalletClient,
} from "./anvil";

const testClient = createTestClient({
  chain: mainnet,
  mode: "anvil",
  transport: http(ANVIL_URL),
});

export const pauseMining = () => setAutomine(testClient, false);

export const resumeMining = () => setAutomine(testClient, true);

export const mineBlock = () => mine(testClient, { blocks: 1 });

const sendWithSameNonce = async function ({
  data,
  hash,
  to,
  value,
}: {
  data?: `0x${string}`;
  hash: Hash;
  to?: Address;
  value?: bigint;
}) {
  const pending = await getTransaction(createEthereumClient(), { hash });
  return sendTransaction(createTestWalletClient(), {
    data,
    gas: pending.gas,
    maxFeePerGas: pending.maxFeePerGas! * 2n,
    maxPriorityFeePerGas: pending.maxPriorityFeePerGas! * 2n,
    nonce: pending.nonce,
    to: to ?? pending.to!,
    value: value ?? 0n,
  });
};

export const speedUp = async function (hash: Hash) {
  const pending = await getTransaction(createEthereumClient(), { hash });
  return sendWithSameNonce({
    data: pending.input,
    hash,
    to: pending.to!,
    value: pending.value,
  });
};

export const cancelInWallet = (hash: Hash) =>
  sendWithSameNonce({ hash, to: TEST_ADDRESS, value: 0n });

export const replaceWith = (hash: Hash) =>
  sendWithSameNonce({
    hash,
    to: "0x000000000000000000000000000000000000dEaD",
    value: 1n,
  });

export const pauseDepositsBefore = async function ({
  hash,
  token,
}: {
  hash: Hash;
  token: Address;
}) {
  const client = createEthereumClient();
  const pending = await getTransaction(client, { hash });
  const treasury = await getTreasury(client, { address: gatewayAddresses[0] });
  const admin = await defaultAdmin(client, { address: treasury });
  await impersonateAccount(testClient, { address: admin });
  await setBalance(testClient, { address: admin, value: parseEther("1") });
  try {
    await writeContract(testClient, {
      abi: treasuryWriteAbi,
      account: admin,
      address: treasury,
      args: [token, false],
      functionName: "setDepositActive",
      maxFeePerGas: pending.maxFeePerGas! * 10n,
      maxPriorityFeePerGas: pending.maxPriorityFeePerGas! * 10n,
    });
  } finally {
    await stopImpersonatingAccount(testClient, { address: admin });
  }
};
