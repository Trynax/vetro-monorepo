export function checkTicketOpen({
  assets,
  requestId,
  token,
}: {
  assets: bigint;
  requestId: bigint;
  token: string;
}) {
  if (assets === 0n) {
    throw new Error(
      `No open exit ticket "${requestId}" on the vault of "${token}": it was never opened, or it was claimed or cancelled`,
    );
  }
}

export function checkTicketReady({
  claimableAt,
  requestId,
  timestamp,
}: {
  claimableAt: bigint;
  requestId: bigint;
  timestamp: bigint;
}) {
  if (timestamp < claimableAt) {
    throw new Error(
      `Exit ticket "${requestId}" is still in cooldown: it is ready at ${claimableAt}, and the latest block is at ${timestamp}`,
    );
  }
}
