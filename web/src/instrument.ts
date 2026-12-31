import * as Sentry from "@sentry/react";

import { beforeSend } from "./utils/sentry";

Sentry.init({
  beforeSend,
  dataCollection: {
    cookies: false,
    httpHeaders: {
      request: { allow: ["referer", "user-agent"] },
      response: false,
    },
    urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
    userInfo: false,
  },
  dsn: import.meta.env.VITE_SENTRY_DSN,
  enabled: !!import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_DEPLOY_ENV,
  integrations: (defaults) =>
    defaults.filter(
      (integration) =>
        integration.name !== "BrowserSession" &&
        integration.name !== "CultureContext",
    ),
});
