import { oftAbi } from "@vetro-protocol/bridge";
import {
  type Address,
  erc20Abi,
  isAddressEqual,
  type Log,
  parseEventLogs,
} from "viem";

/**
 * Reads the amount received by `account` from a transaction's logs, taken from
 * the first ERC-20 Transfer event emitted by `token` whose recipient is
 * `account`. Returns undefined when no such transfer is present, letting
 * callers fall back to their own estimate (e.g. the preview).
 */
export function getReceivedAmount({
  account,
  logs,
  token,
}: {
  account: Address;
  logs: Log[];
  token: Address;
}) {
  const transferLogs = parseEventLogs({
    abi: erc20Abi,
    eventName: "Transfer",
    logs,
  });
  return transferLogs.find(
    (log) =>
      isAddressEqual(log.args.to, account) &&
      isAddressEqual(log.address, token),
  )?.args.value;
}

export const findOftSent = ({
  account,
  address,
  logs,
}: {
  account: Address;
  address: Address;
  logs: Log[];
}) =>
  parseEventLogs({ abi: oftAbi, eventName: "OFTSent", logs }).find(
    (log) =>
      isAddressEqual(log.address, address) &&
      isAddressEqual(log.args.fromAddress, account),
  );
