# Vetro API

The API serves data for the Vetro web application.

## Conventions

- Ethereum addresses are checksummed.
- Raw `uint256` values are decimal strings in the asset's smallest unit unless
  the endpoint says otherwise. Clients format them with the asset decimals.
- Percentages are numbers in percentage points: `9.95` means `9.95%`.
- Unix timestamps from JSON history endpoints are milliseconds; request fields
  that say "seconds" use Unix seconds.
- `period` is one of `1w`, `1m`, `3m`, or `1y`.
- Historical series can omit the live point if it is unavailable.

## Data endpoints

### `GET /analytics/balance-sheet/:gatewayAddress`

Known gateway address. Returns `400` for a malformed address and `404` for an
unknown gateway.

Returns monetary values in the pegged token's smallest unit. `ratio` is
`(total / supply) * 100`; it is `0` when supply is `0`. `surplus` is signed and
can be negative.

```json
{
  "ratio": 100.04,
  "strategicReserves": "10000000000000000000",
  "supply": "11425000000000000000000000",
  "surplus": "4997580000000000000000",
  "total": "11429997580000000000000000",
  "treasuryTotal": "11429987580000000000000000"
}
```

### `GET /analytics/collateralization-ratio/:gatewayAddress`

Deprecated alias of `/analytics/balance-sheet/:gatewayAddress`.

### `GET /analytics/tvl/:gatewayAddress`

Known gateway address. `minted` is in the pegged token's smallest unit.
Returns `400` for a malformed address and `404` for an unknown gateway.

```json
{ "minted": "11425000000000000000000000" }
```

### `GET /analytics/staked/:gatewayAddress`

Known gateway address. `staked` is in the pegged token's smallest unit.
Returns `400` for a malformed address and `404` for an unknown gateway.

```json
{ "staked": "4200000000000000000000000" }
```

### `GET /analytics/treasury/:gatewayAddress`

Known gateway address. The array contains the treasury's whitelisted tokens.
`totalDebt` and `withdrawable` are in the whitelisted token's smallest unit;
`latestPrice` uses `priceDecimals`. `updatedAt` is a Unix timestamp in seconds
and `stalePeriod` is in seconds. A strategy's `apy` and `source` are optional.
Returns `400` for a malformed address and `404` for an unknown gateway.

```json
[
  {
    "activeStrategies": [
      {
        "address": "0xe53c583767923E3e209ce6FD91f6C5D12AE9A308",
        "apy": 3.269585328484523,
        "name": "Morpho SkyMoney USDT Savings",
        "source": {
          "protocol": "morpho",
          "vaultAddress": "0x23f5E9c35820f4baB695Ac1F19c203cC3f8e1e11"
        },
        "totalDebt": "4021526891"
      }
    ],
    "latestPrice": "99987053",
    "priceDecimals": 8,
    "stalePeriod": "90000",
    "tokenAddress": "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    "tokenDecimals": 6,
    "totalDebt": "4021526891",
    "updatedAt": "1762380011",
    "withdrawable": "4032465582"
  }
]
```

### `GET /analytics/yield/:gatewayAddress`

Known gateway address. Returns the Treasury yield allocation and total.
Balances and projected yields use the pegged token's smallest unit; APYs are
percentages. For an unknown strategy yield, the item's `apy` and
`projectedYield` are absent; `total.apy` and `total.projectedYield` are
nullable. Strategy `source` is optional. Returns `400` for a malformed address,
`404` for an unknown gateway, and `500` for an invalid held-token oracle price.

```json
{
  "items": [
    {
      "address": "0xe53c583767923E3e209ce6FD91f6C5D12AE9A308",
      "apy": 3.269585328484523,
      "balance": "4021006335000000000000",
      "name": "Morpho SkyMoney USDT Savings",
      "projectedYield": "131470233167110528800",
      "source": {
        "protocol": "morpho",
        "vaultAddress": "0x23f5E9c35820f4baB695Ac1F19c203cC3f8e1e11"
      },
      "token": "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      "type": "strategy"
    },
    {
      "apy": 0,
      "balance": "10937583900000000000",
      "projectedYield": "0",
      "token": "0xdAC17F958D2ee523a2206206994597C13D831ec7",
      "type": "reserve"
    }
  ],
  "total": {
    "apy": 3.2607158187601577,
    "balance": "4031943918900000000000",
    "projectedYield": "131470233167110528800"
  }
}
```

### `GET /analytics/net-revenue/:gatewayAddress`

Known gateway address. Monetary values use the pegged token's smallest unit;
APY and APR values are percentages. `backendApy`, `backendYield`, `netRevenue`,
`stakerApr`, and `stakerPayouts` are nullable. Returns `400` for a malformed
address, `404` for an unknown gateway, and `500` for an invalid held-token
oracle price or missing staking vault.

```json
{
  "backendApy": 4.87,
  "backendBalance": "665790000000000000000000",
  "backendYield": "32430000000000000000000",
  "netRevenue": "20845000000000000000000",
  "staked": "115850000000000000000000",
  "stakerApr": 10,
  "stakerPayouts": "11585000000000000000000",
  "stakingVaultAddress": "0x476310E34D2810f7d79C43A74E4D79405bd7a925"
}
```

### `GET /analytics/tvl-history/:gatewayAddress/:period`

Known gateway address and valid `period`. Returns UTC-daily records and, when
available, a live point. `timestamp` is milliseconds. `pegBaseUsdPrice`,
`peggedTokenAddress`, and each token's `price` and `unitPrice` are nullable.
Returns `400` for malformed parameters, `404` for an unknown gateway, and
`502` if the subgraph request fails.

```json
[
  {
    "pegBaseUsdPrice": 1,
    "peggedTokenAddress": "0xCa83DDE9c22254f58e771bE5E157773212AcBAc3",
    "timestamp": 1788998400000,
    "tokens": [
      {
        "price": "99991000",
        "tokenAddress": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
        "unitPrice": "100000000",
        "withdrawable": "258609609875"
      }
    ],
    "totalSupply": "443736408129313428461563"
  }
]
```

### `GET /analytics/revenue-history/:gatewayAddress/:period`

Known gateway address and valid `period` (`3m`, `6m` or `1y`). Returns the
weekly protocol revenue of the gateway. Amounts are strings in the pegged
token's smallest unit. Weeks start on Monday 00:00 UTC, and `timestamp` is milliseconds. The last week is the current, partial week. `total` is the revenue of all the history, whatever
the period. Returns `400` for malformed parameters, `404` for an unknown gateway, and `502` if the subgraph request fails.

```jsonc
{
  "total": {
    "mintFees": "0",
    "redeemFees": "1250430000000000000000",
    "strategyLosses": "312000000000000000000",
    "strategyProfit": "48210550000000000000000",
  },
  "weeks": [
    {
      "mintFees": "0",
      "redeemFees": "84000000000000000000",
      "strategyLosses": "0",
      "strategyProfit": "3120440000000000000000",
      "timestamp": 1789344000000,
    },
    // ...one record per week...
  ],
}
```

### `GET /borrow/:marketId/apr-history/:period`

Known Morpho market id and valid `period`. `apr` is a decimal ratio, and
`timestamp` is milliseconds. Returns `400` for a malformed market id or invalid
period, `404` for an unsupported market, and `502` if Morpho fails.

```json
[
  { "apr": 0.030876974516304074, "timestamp": 1773670127000 },
  { "apr": 0.030186349361423972, "timestamp": 1773619200000 }
]
```

### `GET /borrow/:marketId/collateral-assets`

Known Morpho market id. `collateralAssets` is a number in raw collateral-token
units.
Returns `400` for a malformed market id, `404` for an unsupported market, and
`502` if Morpho fails.

```json
{ "collateralAssets": 219819281899 }
```

### `GET /hemi-earn/cost-basis/:address`

Well-formed Ethereum address. Keys are checksummed Hemi Earn share addresses;
values are decimal strings in the pegged token's smallest unit or `null` when
no usable deposit or transfer-in price exists. Strings can have a fractional
part. `costBasis` is `{}` when the address holds no shares. Returns `404` for a malformed
address, `502` if the indexer fails or is unset, and `500` if a Hemi Router read
fails. Maximum age: 30 seconds.

```json
{
  "costBasis": {
    "0x0000000000000000000000000000000000000002": "1010000000000000000"
  }
}
```

### `GET /hemi-earn/requests/:address`

Well-formed Ethereum address. `requests` is newest first and `[]` when there
are no requests. Amounts and timestamps are strings; timestamps are seconds.
`amountOut`, `claimableAt`, `claimTxHash`, `failureReason`, `processedAt`,
`processTxHash`, `receivedAt`, and `recoverTxHash` are nullable. `status` is
`PENDING`, `FAILED`, `FULFILLED`, `CANCELLED`, `FINALIZED`, or `RECOVERED`.
Returns `404` for a malformed address and `502` if the indexer fails or is unset.
Maximum age: 10 seconds.

```json
{
  "requests": [
    {
      "amountIn": "1000000000000000000",
      "amountOut": "1000000000000000000",
      "asset": "0x0000000000000000000000000000000000000003",
      "automatic": true,
      "cancellationRequested": false,
      "claimableAt": "1759162900",
      "claimTxHash": "0x0000000000000000000000000000000000000000000000000000000000000002",
      "failed": false,
      "failureReason": null,
      "kind": "DEPOSIT",
      "processedAt": "1759162850",
      "processTxHash": "0x0000000000000000000000000000000000000000000000000000000000000003",
      "receivedAt": "1759162830",
      "receiver": "0x0000000000000000000000000000000000000001",
      "recoverTxHash": null,
      "requestId": "6",
      "requestTxHash": "0x0000000000000000000000000000000000000000000000000000000000000001",
      "requestedAt": "1759162804",
      "retryCount": 0,
      "status": "FINALIZED"
    }
  ]
}
```

### `GET /hemi-earn/terms`

Returns the current Terms and EIP-712 signing data. `termsHash` is a keccak256
bytes32 string. Always current.

```json
{
  "domain": {
    "chainId": 43111,
    "name": "Vetro Terms Acceptance",
    "version": "1"
  },
  "primaryType": "TermsAcceptance",
  "statement": "I agree to the Vetro Terms of Use, …",
  "termsHash": "0x1111111111111111111111111111111111111111111111111111111111111111",
  "termsUrl": "https://vetro.org/terms-of-use",
  "termsVersion": "1",
  "types": {
    "TermsAcceptance": [
      { "name": "statement", "type": "string" },
      { "name": "termsUrl", "type": "string" },
      { "name": "termsHash", "type": "bytes32" },
      { "name": "termsVersion", "type": "string" },
      { "name": "account", "type": "address" },
      { "name": "issuedAt", "type": "uint256" }
    ]
  }
}
```

### `GET /hemi-earn/terms/acceptance/:address`

Well-formed Ethereum address. Returns the latest accepted Terms version.
Returns `404` if the address is malformed or has no acceptance. Always current.

```json
{ "acceptedVersion": "1" }
```

### `POST /hemi-earn/terms/acceptance`

Body:

```json
{
  "account": "0x0000000000000000000000000000000000000001",
  "issuedAt": 1798000000,
  "signature": "0x...",
  "termsVersion": "1"
}
```

`issuedAt` is Unix time in seconds, at most 10 minutes in the past or 60 seconds
in the future. Sign the current `statement`, `termsUrl`, `termsHash`, and
`termsVersion` from `GET /hemi-earn/terms` with `account` and `issuedAt`, using
the returned EIP-712 domain, primary type, and types. `signature` is a 65-byte
EOA signature. Returns `200` with `{ "acceptedVersion": "1" }`; repeating a
valid request for an accepted version returns `200` and keeps the original
record. Returns `400` for malformed
input, `401` for an invalid signature, `409` for a non-current Terms version,
`413` for a body over 2 KB, and `422` if `issuedAt` is outside the allowed
time window.

### `GET /liquidity/pools`

Query parameters:

| Param           | Default | Values                                                                                 |
| --------------- | ------- | -------------------------------------------------------------------------------------- |
| `includeLowTvl` | `false` | `true` or `false`; `true` includes unrewarded pools with TVL below $500 or unknown TVL |
| `includeRanges` | `false` | `true` or `false`; `true` includes configured range rows for included pools            |

Returns DEX pools with coins and reward information. `tvlUsd`,
`volumeUsd24h`, `apr`, and each coin's `usdPrice` are nullable. Pool amounts
are in token units; APRs are percentages. `dexMetadata`, reward `aprMax`, and
`range` are optional; range rows share their pool's address and have
`lowerPrice` and `upperPrice`. BrownFi `fee` and `overrideFee` are in
hundredths of a basis point; a zero override means use `fee`. Returns `400` for
invalid query parameters and `500` if all venues fail.

```json
[
  {
    "address": "0xC4C5e8edB69100108C428E88329039b715E3AAd1",
    "apr": 5.28,
    "chainId": 1,
    "coins": [
      {
        "address": "0x476310E34D2810f7d79C43A74E4D79405bd7a925",
        "amount": 36894.62,
        "usdPrice": 1.0412
      },
      {
        "address": "0xCa83DDE9c22254f58e771bE5E157773212AcBAc3",
        "amount": 38189.11,
        "usdPrice": 0.9996
      }
    ],
    "dex": "curve",
    "dexMetadata": {
      "gaugeAddress": "0x737e7700e03A8c451C9B72103554a40760F1B57A",
      "lpTokenAddress": "0xC4C5e8edB69100108C428E88329039b715E3AAd1",
      "poolId": "factory-stable-ng-123"
    },
    "rewards": [
      {
        "apr": 19.07,
        "source": "curveGauge",
        "sourceMetadata": {
          "gaugeAddress": "0x737e7700e03A8c451C9B72103554a40760F1B57A"
        },
        "tokens": [
          {
            "address": "0xD533a949740bb3306d119CC777fa900bA034cd52",
            "chainId": 1
          }
        ]
      }
    ],
    "tvlUsd": 73456.18,
    "volumeUsd24h": 0
  }
]
```

### `GET /variable-stake/cost-basis/:address`

Well-formed Ethereum address. Keys are staking vault addresses; values are
raw strings in the vault asset's smallest unit. Vaults with no position use
`"0"`. Returns `404` for a malformed address and `502` if the subgraph request
fails. Maximum age: 10 seconds.

```json
{
  "0x476310E34D2810f7d79C43A74E4D79405bd7a925": "1500000000000000000",
  "0x0cB9D84d4bcEc8d3D5B2d99a6F07f4605325987e": "0"
}
```

### `GET /variable-stake/apy`

Returns an object keyed by staking vault address. `apy` is a percentage number;
a real 0% APY is `0`. A vault with no available value is omitted; returns `500`
if none are available.

```json
{
  "0x476310E34D2810f7d79C43A74E4D79405bd7a925": { "apy": 9.95 },
  "0x0cB9D84d4bcEc8d3D5B2d99a6F07f4605325987e": { "apy": 0 }
}
```

### `GET /variable-stake/apy-history/:stakingVaultAddress/:period`

Known staking vault and valid `period`. `apy` is a percentage number and
`timestamp` is milliseconds. Returns `400` for malformed parameters, `404`
for an unknown vault, and `502` if the subgraph request fails.

```json
[
  { "apy": 9.81, "timestamp": 1707782400000 },
  { "apy": 9.95, "timestamp": 1707868800000 }
]
```

### `GET /variable-stake/composition/:stakingVaultAddress`

Known staking vault. `total` and item `amount` values are in the pegged token's
smallest unit. `share` is a fraction of `total` and `type` is `strategy` or
`reserve`. Returns `400` for malformed parameters, `404` for an unknown vault,
and `500` for a stale or non-positive oracle price.

```json
{
  "items": [
    {
      "amount": "6900000000000000000000000",
      "name": "Morpho AlphaPing USDC Core",
      "share": 0.69,
      "token": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      "type": "strategy"
    },
    {
      "amount": "3100000000000000000000000",
      "share": 0.31,
      "token": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
      "type": "reserve"
    }
  ],
  "total": "10000000000000000000000000"
}
```

### `GET /variable-stake/share-value-history/:stakingVaultAddress/:period`

Known staking vault and valid `period`. `shareValue` is the human-readable
exchange rate for one share in underlying pegged-token units; `timestamp` is
milliseconds. Returns `400` for malformed parameters, `404` for an unknown
vault, and `502` if the subgraph request fails.

```json
[
  { "shareValue": 1.000412938421, "timestamp": 1707782400000 },
  { "shareValue": 1.000506129482, "timestamp": 1707868800000 }
]
```

### `GET /variable-stake/total-deposits-history/:stakingVaultAddress/:period`

Known staking vault and valid `period`. `totalDeposits` is in the pegged token's
smallest unit and `timestamp` is milliseconds. Returns `400` for malformed
parameters, `404` for an unknown vault, and `502` if the subgraph request fails.

```json
[
  { "totalDeposits": "5000000000000000000000", "timestamp": 1707782400000 },
  { "totalDeposits": "5100000000000000000000", "timestamp": 1707868800000 }
]
```

### `GET /variable-stake/rewards/:address`

Well-formed Ethereum address. The response is keyed by staking vault address,
with an empty array for no rewards. Returns `404` for a malformed address and
`500` if Merkl fails. Maximum age: 60 seconds.

```json
{
  "0x476310E34D2810f7d79C43A74E4D79405bd7a925": [
    {
      "amount": "1000000000000000000",
      "breakdowns": [],
      "claimed": "0",
      "distributionChainId": 1,
      "pending": "0",
      "proofs": [],
      "recipient": "0x0000000000000000000000000000000000000001",
      "root": "0x...",
      "token": {
        "address": "0x476310E34D2810f7d79C43A74E4D79405bd7a925",
        "chainId": 1,
        "decimals": 18,
        "price": 1.04,
        "symbol": "sVUSD"
      }
    }
  ],
  "0x0cB9D84d4bcEc8d3D5B2d99a6F07f4605325987e": []
}
```

### `GET /variable-stake/exit-queue/:gatewayAddress`

Known gateway address. `assets` is in the pegged token's smallest unit.
`openTickets` is a count. Returns `400` for malformed parameters, `404` for
an unknown gateway, and `502` if the subgraph request fails.

```json
{
  "assets": "4200000000000000000",
  "openTickets": 1
}
```

### `GET /variable-stake/exit-tickets/:address`

Well-formed Ethereum address. Returns the user's exit tickets. Amounts and
timestamps are strings; `claimableAt` is Unix seconds. `cancelTxHash` and
`claimTxHash` are each nullable; at most one is non-null. Returns `404` for a
malformed address and `502` if the subgraph request fails. Maximum age:
60 seconds.

```json
[
  {
    "requestId": "1",
    "requestTxHash": "0x0000000000000000000000000000000000000000000000000000000000000001",
    "stakingVaultAddress": "0x0000000000000000000000000000000000000002",
    "owner": "0x0000000000000000000000000000000000000001",
    "assets": "1050000000000000000",
    "shares": "1000000000000000000",
    "claimableAt": "1700000000",
    "cancelTxHash": null,
    "claimTxHash": "0x0000000000000000000000000000000000000000000000000000000000000004"
  }
]
```

### `GET /ve-vetro/:address`

Well-formed Ethereum address. Returns claims and owned positions; `claims` and
`positions` are `[]` when the address has none. Amounts and token ids are
strings; timestamps and unlock times are Unix seconds. Returns `404` for a
malformed address, `500` if a source reaches its 1000-row limit, and `502` if
the subgraph request fails. Maximum age: 10 seconds.

```json
{
  "claims": [
    {
      "amount": "1250000000000000000000",
      "claimant": "0x0000000000000000000000000000000000000001",
      "positionTokenId": "42",
      "recipient": "0x0000000000000000000000000000000000000001",
      "timestamp": 1801353600,
      "transactionHash": "0x0000000000000000000000000000000000000000000000000000000000000001",
      "veHemiTokenIds": ["1203", "1388"]
    }
  ],
  "indexedBlock": 5700123,
  "positions": [
    {
      "amount": "1250000000000000000000",
      "status": "active",
      "tokenId": "42",
      "transferable": false,
      "unlockTime": 1832889600
    }
  ]
}
```

### `POST /contact`

`multipart/form-data` fields:

| Field      | Required                     | Constraints                          |
| ---------- | ---------------------------- | ------------------------------------ |
| `category` | Yes                          | `swap`, `bridge`, `earn`, or `other` |
| `email`    | Yes                          | Well-formed email address            |
| `message`  | Yes                          | 1–5000 characters                    |
| `token`    | When Turnstile is configured | Cloudflare Turnstile token           |

The whole request body has a 50,000-byte limit. Unknown fields are ignored.
Returns `204` with no body on success, `400` for invalid fields, `413` for an
oversized body, `403` for Turnstile failure, and `500` if the support email
fails.

## Configuration

Values in `wrangler.jsonc` differ by environment. The local values below are
configured values, not application defaults.

| Variable                      | Value and behavior when unset                                                                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CONTACT_FORM_RECIPIENT`      | Verified Email Routing destination; contact email fails if unset. Local: `support@vetro.org`.                                                    |
| `CONTACT_FORM_SENDER`         | Address on a verified Email Routing sending domain; contact email fails if unset. Local: `noreply@forms.vetro.org`.                              |
| `CUSTOM_RPC_URL_HEMI`         | Hemi RPC URL(s), joined by `+` for fallback; viem's default if unset.                                                                            |
| `CUSTOM_RPC_URL_MAINNET`      | Ethereum RPC URL(s), joined by `+` for fallback; viem's default if unset. Local: `https://eth.drpc.org`.                                         |
| `HEMI_EARN_INDEXER_API_KEY`   | Indexer Bearer token (secret); no authorization header if unset.                                                                                 |
| `HEMI_EARN_INDEXER_URL`       | Indexer GraphQL URL; Hemi Earn indexer endpoints return `502` if unset. Local: `http://localhost:8080/v1/graphql`.                               |
| `HEMI_EARN_TERMS_HASH`        | 32-byte hex keccak256 hash of the current Terms; Terms endpoints return `500` if unset or malformed.                                             |
| `HEMI_EARN_TERMS_URL`         | Current Terms URL; Terms endpoints return `500` if unset. Local: `https://vetro.org/terms-of-use`.                                               |
| `HEMI_EARN_TERMS_VERSION`     | Current Terms version; Terms endpoints return `500` if unset. Change it when the Terms text or signed statement changes. Local: `1`.             |
| `MERKL_OPPORTUNITY_SVETBTC`   | Merkl opportunity id; that vault has no rewards if unset.                                                                                        |
| `MERKL_OPPORTUNITY_SVUSD`     | Merkl opportunity id; that vault has no rewards if unset.                                                                                        |
| `ORIGINS`                     | Comma-separated allowed origins, supporting `*` globs; all requests return `500` if unset. Local: `http://localhost:3000,http://localhost:5173`. |
| `PORTAL_API_URL`              | Portal API base URL; Portal-backed price reads cannot resolve if unset. Local: `http://localhost:3006`.                                          |
| `SENTRY_DSN`                  | Sentry DSN; reporting is disabled if unset.                                                                                                      |
| `SENTRY_RELEASE`              | Sentry release identifier; set at deploy time to match uploaded source maps.                                                                     |
| `SUBGRAPH_API_KEY`            | The Graph gateway API key (secret); required for gateway subgraph access.                                                                        |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Comma-separated allowed hostnames; hostname checking is skipped if unset.                                                                        |
| `TURNSTILE_SECRET_KEY`        | Turnstile secret key; contact verification is skipped if unset.                                                                                  |
| `VETRO_APP_SUBGRAPH_ID`       | App subgraph id; required unless `VETRO_APP_SUBGRAPH_URL` is set.                                                                                |
| `VETRO_APP_SUBGRAPH_URL`      | App subgraph URL; if unset, uses The Graph gateway with its id and API key. Local: `http://localhost:8000/subgraphs/name/vetro-app-subgraph`.    |
| `VE_VETRO_SUBGRAPH_ID`        | veVETRO subgraph id; required unless `VE_VETRO_SUBGRAPH_URL` is set.                                                                             |
| `VE_VETRO_SUBGRAPH_URL`       | veVETRO subgraph URL; if unset, uses The Graph gateway with its id and API key. Local: `http://localhost:8000/subgraphs/name/ve-vetro-subgraph`. |
| `WEBSITE_URL`                 | Public web app URL used in contact acknowledgements. Local: `http://localhost:5173/`.                                                            |

When the Terms text changes, compute its hash with
`pnpm --filter @vetro-protocol/api run terms:hash` from the repository root,
then update the hash and version.

## Setup and deployment

Configure the `SEND_EMAIL` binding and verify the sending domain and recipient
in Cloudflare Email Routing. Configure a `CACHE_KV` namespace and a D1 database
bound as `DB` for each environment in `wrangler.jsonc`.

From `api/`, set local secrets in `.dev.vars`, apply local migrations, and start
the Worker:

```sh
pnpm wrangler d1 migrations apply DB --local
pnpm dev
```

Set production secrets with `pnpm wrangler secret put <NAME> --env production`.
Apply D1 migrations and deploy from `api/`:

```sh
pnpm wrangler d1 migrations apply DB --env staging --remote
pnpm wrangler d1 migrations apply DB --env production --remote
pnpm wrangler deploy --env staging
RELEASE=$(pnpm sentry-cli releases propose-version)
pnpm wrangler deploy --env production --outdir dist --var SENTRY_RELEASE:$RELEASE
pnpm sentry-cli sourcemaps upload --release=$RELEASE dist
```

Source map upload requires `SENTRY_AUTH_TOKEN`, `SENTRY_ORG=hemi-labs`,
and `SENTRY_PROJECT=vetro-api`. Set these alongside the deployment
credentials used by Workers Builds.
