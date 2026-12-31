import {
  type Breadcrumb,
  type ErrorEvent,
  type EventHint,
} from "@sentry/react";
import { redactValues } from "@vetro-protocol/core";

import { connectOrigins } from "./connectOrigins";

// EIP-1193 "Disconnected": the provider is not connected to any chain.
const disconnectedErrorCode = 4900;

const extensionContextInvalidated = "Extension context invalidated";
const walletMustHaveAtLeastOneAccount = "wallet must has at least one account";

// Wallet extensions reject promises with plain objects or strings we can't act
// on. Generic RPC codes like -32603 are not matched because real errors use
// them.
export function isWalletExtensionError(exception: unknown) {
  if (typeof exception === "string") {
    return exception.includes(extensionContextInvalidated);
  }
  if (typeof exception !== "object" || exception === null) {
    return false;
  }
  const { code, message } = exception as { code?: unknown; message?: unknown };
  return (
    code === disconnectedErrorCode ||
    (typeof message === "string" &&
      (message.includes(extensionContextInvalidated) ||
        message.includes(walletMustHaveAtLeastOneAccount)))
  );
}

function isAllowedRequest({ category, data }: Breadcrumb) {
  if (category !== "fetch" && category !== "xhr") {
    return true;
  }
  const url = data?.url;
  if (typeof url !== "string" || !url || !URL.canParse(url, location.origin)) {
    return false;
  }
  const { origin } = new URL(url, location.origin);
  return origin === location.origin || connectOrigins.includes(origin);
}

export function beforeSend(event: ErrorEvent, hint: EventHint) {
  if (isWalletExtensionError(hint.originalException)) {
    return null;
  }
  if (event.contexts) {
    delete event.contexts.culture;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.filter(isAllowedRequest);
  }
  return redactValues(event) as ErrorEvent;
}
