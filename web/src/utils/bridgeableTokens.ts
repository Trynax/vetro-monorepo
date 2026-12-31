import { knownTokens } from "@vetro-protocol/core";
import { sVetBtcAddress, sVusdAddress } from "@vetro-protocol/earn";
import type { BridgeableToken } from "types";
import { type Address, type Chain, isAddressEqual } from "viem";
import { arbitrum, base, bsc, hemi, mainnet, optimism } from "viem/chains";

type BridgeTokenChainEntry = {
  address: Address;
  chainId: Chain["id"];
  oftAdapterAddress?: Address;
};

const bridgeableTokens: BridgeTokenChainEntry[] = [
  // VUSD
  {
    address: "0xCa83DDE9c22254f58e771bE5E157773212AcBAc3",
    chainId: mainnet.id,
    oftAdapterAddress: "0xFc8Acf5ef1E8839Ec94151740CfEd95D7E579Afb",
  },
  {
    address: "0xD3599AE62EE280709A22268a46d23164214e345B",
    chainId: hemi.id,
  },
  {
    address: "0xCE2c108fB49551f6d27BBb529Ad1938835ac3574",
    chainId: arbitrum.id,
  },
  {
    address: "0x8a654093e21703afc8d038FF253A3c974C5C2957",
    chainId: base.id,
  },
  {
    address: "0x10061d0593441Ff74536158592e1Be3F4C7B180C",
    chainId: bsc.id,
  },
  {
    address: "0xb591169E6508983CC6618738cC73c9F09c38dE14",
    chainId: optimism.id,
  },
  // sVUSD
  {
    address: sVusdAddress,
    chainId: mainnet.id,
    oftAdapterAddress: "0x968563eeD04e0289ccC79d7029bFc79F040605f0",
  },
  {
    address: "0xfe875CC86cC6BC2E93ab330D6b2c408C3Cd79710",
    chainId: hemi.id,
  },
  {
    address: "0x50c580227764b621c0433bB6Ab756C781c495ce7",
    chainId: arbitrum.id,
  },
  {
    address: "0xb174750002068862Dfe7DF38F974a950F189386a",
    chainId: base.id,
  },
  {
    address: "0xC141B66eE4262Ba46Ea29578955C274fD4A96515",
    chainId: bsc.id,
  },
  {
    address: "0x92273Ca3356379C2fe870FE3805cc5e7aB6d19c6",
    chainId: optimism.id,
  },
  // vetBTC
  {
    address: "0xf196C68233464A16CFDa319a47c21f4cECa62001",
    chainId: mainnet.id,
    oftAdapterAddress: "0x63413dA01EE7E1cec9d51EE27B3FAf81d786821c",
  },
  {
    address: "0xfF16E26B7fFCf24c378D57DF536dC5eC104a7dE4",
    chainId: hemi.id,
  },
  {
    address: "0x0b874b240eF6D9d9543dBDEB224CDDC4BA71FD0f",
    chainId: arbitrum.id,
  },
  {
    address: "0x605EDFDA1EA02cE9d2d2702e31064867F67aF043",
    chainId: base.id,
  },
  {
    address: "0xD46ac62F9C145B64146AFadB848476B209b6b420",
    chainId: bsc.id,
  },
  {
    address: "0x974af4a481895FB9A29829F87980088f6B93E1DF",
    chainId: optimism.id,
  },
  // svetBTC
  {
    address: sVetBtcAddress,
    chainId: mainnet.id,
    oftAdapterAddress: "0x010F0Bd6576949e6ac6eEa11Ed8C535388340e94",
  },
  {
    address: "0xD8D63De3b64bd06d99F8F5AD8B78Ed2fE7525eC0",
    chainId: hemi.id,
  },
  {
    address: "0x54181404A037757eb5271Ee4a02CA51844f25eaA",
    chainId: arbitrum.id,
  },
  {
    address: "0x781aea37b81F3CF3Fb9a97E9568BdAF36d2DEF3d",
    chainId: base.id,
  },
  {
    address: "0x37D8C0AFeeF48AA9D925475CF6c73E4D8c74d931",
    chainId: bsc.id,
  },
  {
    address: "0x62D2A7D31e8a61a7aCD472c98c657E053EB01b96",
    chainId: optimism.id,
  },
];

export const knownBridgeableTokens: BridgeableToken[] =
  bridgeableTokens.flatMap(function ({ address, chainId, oftAdapterAddress }) {
    const token = knownTokens.find(
      (t) => isAddressEqual(t.address, address) && t.chainId === chainId,
    );
    return token ? [{ ...token, oftAdapterAddress }] : [];
  });
