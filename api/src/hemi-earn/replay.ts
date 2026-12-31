import { type Address } from "viem";

type RatePoint = { denominator: string; numerator: string };

export type CostBasisEvent =
  | {
      kind: "DEPOSIT";
      share: string;
      shares: string;
      sharesMinted: string | null;
      staked: string | null;
    }
  | { kind: "REDEEM"; share: string; shares: string }
  | {
      kind: "TRANSFER_IN";
      rate: RatePoint | null;
      share: string;
      value: string;
    }
  | { kind: "TRANSFER_OUT"; share: string; value: string };

type Position = { costBasis: bigint | null; shares: bigint };

export const WAD_DECIMALS = 18;
const WAD = 10n ** BigInt(WAD_DECIMALS);

const emptyPosition: Position = { costBasis: 0n, shares: 0n };

const priceTransferIn = ({ rate, value }: { rate: RatePoint; value: string }) =>
  (BigInt(value) * BigInt(rate.numerator) * WAD) / BigInt(rate.denominator);

const acquire = ({
  cost,
  position,
  shares,
}: {
  cost: bigint | null;
  position: Position;
  shares: bigint;
}) => ({
  costBasis:
    position.costBasis === null || cost === null
      ? null
      : position.costBasis + cost,
  shares: position.shares + shares,
});

function dispose({ position, shares }: { position: Position; shares: bigint }) {
  if (shares >= position.shares) {
    return emptyPosition;
  }
  return {
    costBasis:
      position.costBasis === null
        ? null
        : (position.costBasis * (position.shares - shares)) / position.shares,
    shares: position.shares - shares,
  };
}

// The share OFT trims the minted shares to its shared decimals, so the holder
// gets fewer shares than the vault minted. Book only the staked value that
// the received shares represent, so a new position does not start at a loss.
function priceDeposit({
  shares,
  sharesMinted,
  staked,
}: {
  shares: string;
  sharesMinted: string | null;
  staked: string | null;
}) {
  if (staked === null) {
    return null;
  }
  const cost = BigInt(staked) * WAD;
  if (sharesMinted === null || BigInt(sharesMinted) === 0n) {
    return cost;
  }
  return (cost * BigInt(shares)) / BigInt(sharesMinted);
}

function applyEvent({
  event,
  position,
}: {
  event: CostBasisEvent;
  position: Position;
}) {
  if (event.kind === "DEPOSIT") {
    return acquire({
      cost: priceDeposit(event),
      position,
      shares: BigInt(event.shares),
    });
  }
  if (event.kind === "TRANSFER_IN") {
    return acquire({
      cost:
        event.rate === null
          ? null
          : priceTransferIn({ rate: event.rate, value: event.value }),
      position,
      shares: BigInt(event.value),
    });
  }
  if (event.kind === "REDEEM") {
    return dispose({ position, shares: BigInt(event.shares) });
  }
  return dispose({ position, shares: BigInt(event.value) });
}

/**
 * Replay the events of a holder, oldest first, and return the WAD-scaled cost
 * basis and the shares of each share token. Acquisitions (deposits, transfers
 * in) add their cost and shares. Disposals (redeems, transfers out) reduce the
 * cost basis in proportion to the shares that leave, and a full exit zeroes the
 * position.
 */
export function replayCostBasis(events: CostBasisEvent[]) {
  const positions = new Map<Address, Position>();
  for (const event of events) {
    const share = event.share as Address;
    positions.set(
      share,
      applyEvent({ event, position: positions.get(share) ?? emptyPosition }),
    );
  }
  return positions;
}
