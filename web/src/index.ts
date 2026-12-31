// Worker entry point – proxies static assets and injects security headers.

/// <reference types="@cloudflare/workers-types" />

import { restrictedCountries } from "@vetro-protocol/core";
import { connectOrigins } from "utils/connectOrigins";
import { getCanonicalUrl, getUrlOrigin } from "utils/url";

type Env = {
  ASSETS: Fetcher;
};

// CSP img-src values required for WalletConnect / Reown Appkit.
// https://docs.reown.com/advanced/security/content-security-policy
const walletImgSrc = [
  "https://walletconnect.com",
  "https://walletconnect.org",
  "https://secure.walletconnect.com",
  "https://secure.walletconnect.org",
  "https://api.web3modal.com",
  "https://api.web3modal.org",
].join(" ");

// CSP frame-src values required for WalletConnect / Reown Appkit + Coinbase.
// https://docs.reown.com/advanced/security/content-security-policy
const walletFrameSrc = [
  "https://verify.walletconnect.com",
  "https://verify.walletconnect.org",
  "https://secure.walletconnect.com",
  "https://secure.walletconnect.org",
  "https://keys.coinbase.com",
].join(" ");

const analyticsOrigin = getUrlOrigin(import.meta.env.VITE_ANALYTICS_URL);

// Build connect-src dynamically from env vars baked in at build time.
const connectSrc = ["'self'", ...connectOrigins].join(" ");

// Production CSP is strict and includes a nonce. In dev mode, Vite injects an
// inline React Fast Refresh preamble script, so 'unsafe-inline' is required
// and would be overridden by including a nonce.
const buildScriptSrc = (nonce: string) =>
  [
    "'self'",
    "https://static.cloudflareinsights.com", // Web Analytics beacon.
    "https://challenges.cloudflare.com", // Cloudflare bot management / challenge widget.
    ...(analyticsOrigin ? [analyticsOrigin] : []),
    ...(import.meta.env.DEV ? ["'unsafe-inline'"] : [`'nonce-${nonce}'`]),
  ].join(" ");

// Deny all permissions – mirrors api/src/security-headers.ts.
const permissionsPolicy = [
  "accelerometer",
  "ambient-light-sensor",
  "attribution-reporting",
  "autoplay",
  "battery",
  "bluetooth",
  "camera",
  "ch-ua",
  "ch-ua-arch",
  "ch-ua-bitness",
  "ch-ua-full-version",
  "ch-ua-full-version-list",
  "ch-ua-mobile",
  "ch-ua-model",
  "ch-ua-platform",
  "ch-ua-platform-version",
  "ch-ua-wow64",
  "compute-pressure",
  "cross-origin-isolated",
  "direct-sockets",
  "display-capture",
  "encrypted-media",
  "execution-while-not-rendered",
  "execution-while-out-of-viewport",
  "fullscreen",
  "geolocation",
  "gyroscope",
  "hid",
  "identity-credentials-get",
  "idle-detection",
  "keyboard-map",
  "magnetometer",
  "microphone",
  "midi",
  "navigation-override",
  "payment",
  "picture-in-picture",
  "publickey-credentials-get",
  "screen-wake-lock",
  "serial",
  "storage-access",
  "sync-xhr",
  "usb",
  "web-share",
  "window-management",
  "xr-spatial-tracking",
]
  .map((feature) => `${feature}=()`)
  .join(", ");

// Generates a cryptographically random nonce per request.
function generateNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

// Builds a Content-Security-Policy header for a request with the given nonce.
//
// The nonce in script-src is redundant with 'self' for our own bundled
// scripts, but Cloudflare's JavaScript Detections parses the CSP response
// header and reuses this nonce for the inline scripts it injects.
// https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/#if-you-have-a-content-security-policy-csp
const buildCsp = (nonce: string) =>
  [
    "base-uri 'none'",
    `connect-src ${connectSrc}`,
    "default-src 'none'",
    "font-src 'self' https://fonts.gstatic.com",
    "form-action 'none'",
    "frame-ancestors 'none'",
    // WalletConnect verify + Coinbase smart wallet + Cloudflare challenges
    // (bot management / Turnstile) render in iframes.
    `frame-src 'self' ${walletFrameSrc} https://challenges.cloudflare.com`,
    `img-src 'self' data: https://hemilabs.github.io https://cdn.jsdelivr.net/gh/curvefi/curve-assets/images/assets/ ${walletImgSrc}`,
    `script-src ${buildScriptSrc(nonce)}`,
    // Tailwind v4 injects styles via a <style> tag, so 'unsafe-inline' is needed.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "worker-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");

// Applied to all responses – these have meaningful effect on sub-resources.
const commonHeaders = {
  "Content-Security-Policy": [
    "default-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    "block-all-mixed-content",
    "require-trusted-types-for 'script'",
  ].join("; "),
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
};

// Applied only to HTML documents – these are navigation-level controls.
// CSP is set per-request (with a fresh nonce) in the fetch handler so it
// overrides the commonHeaders CSP.
const htmlHeaders = {
  // See https://docs.base.org/smart-wallet/quickstart#cross-origin-opener-policy
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Origin-Agent-Cluster": "?1",
  "Permissions-Policy": permissionsPolicy,
  "X-DNS-Prefetch-Control": "off",
  "X-Frame-Options": "DENY",
};

const restrictedCountrySet = new Set(restrictedCountries);

function isGeoRestricted(request: Request) {
  const cf = request.cf;
  if (!cf) {
    return false;
  }
  return restrictedCountrySet.has(String(cf.country ?? ""));
}

export default {
  async fetch(request: Request, env: Env) {
    const response = await env.ASSETS.fetch(request);
    const newResponse = new Response(response.body, response);

    for (const [key, value] of Object.entries(commonHeaders)) {
      newResponse.headers.set(key, value);
    }

    const contentType = response.headers.get("Content-Type") ?? "";
    if (!contentType.includes("text/html")) {
      return newResponse;
    }

    for (const [key, value] of Object.entries(htmlHeaders)) {
      newResponse.headers.set(key, value);
    }

    // Geo-restriction session cookie for front-end blocking.
    const restricted = isGeoRestricted(request);
    newResponse.headers.append(
      "Set-Cookie",
      `geo-restricted=${restricted ? "1" : "0"}; SameSite=Strict; Secure; Path=/`,
    );

    // Add dynamic Content-Security-Policy header with unique per-request nonce.
    newResponse.headers.set(
      "Content-Security-Policy",
      buildCsp(generateNonce()),
    );

    // All routes serve the same index.html, so og:url must come from the
    // request. Otherwise Facebook and LinkedIn link every share to one page.
    return new HTMLRewriter()
      .on('meta[property="og:url"]', {
        element(element) {
          element.setAttribute("content", getCanonicalUrl(request.url));
        },
      })
      .transform(newResponse);
  },
} satisfies ExportedHandler<Env>;
