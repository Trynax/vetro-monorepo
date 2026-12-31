import { allChains } from "networks";

import { getUrlOrigin } from "./url";

// WalletConnect / Reown AppKit + Coinbase Wallet endpoints.
// https://docs.reown.com/advanced/security/content-security-policy
const walletConnectUrls = [
  "https://rpc.walletconnect.com",
  "https://rpc.walletconnect.org",
  "https://relay.walletconnect.com",
  "https://relay.walletconnect.org",
  "wss://relay.walletconnect.com",
  "wss://relay.walletconnect.org",
  "https://pulse.walletconnect.com",
  "https://pulse.walletconnect.org",
  "https://api.web3modal.com",
  "https://api.web3modal.org",
  "https://keys.walletconnect.com",
  "https://keys.walletconnect.org",
  "wss://www.walletlink.org",
  "https://cca-lite.coinbase.com",
  "https://keys.coinbase.com",
];

const allUrls: (string | undefined)[] = [
  import.meta.env.VITE_PORTAL_API_URL,
  import.meta.env.VITE_VETRO_API_URL,
  ...allChains.flatMap((chain) => chain.rpcUrls.default.http),
  ...walletConnectUrls,
  import.meta.env.VITE_SENTRY_DSN,
  import.meta.env.VITE_ANALYTICS_URL,
  "https://cloudflareinsights.com", // Cloudflare Web Beacon analytics.
];

export const connectOrigins = allUrls.map(getUrlOrigin).filter(Boolean);
