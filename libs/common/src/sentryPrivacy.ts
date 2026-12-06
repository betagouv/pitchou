import type { NodeOptions } from "@sentry/sveltekit";
import { sanitizeEvent } from "./sentryPrivacy/event.ts";
import { sanitizeInpSpan, sanitizeSamplingContext } from "./sentryPrivacy/trace.ts";

function sanitizeSession(payload: unknown) {
  if (!payload || typeof payload !== "object") return;
  if ("did" in payload) delete payload.did;
  if ("abnormal_mechanism" in payload) delete payload.abnormal_mechanism;
  if ("attrs" in payload && typeof payload.attrs === "object" && payload.attrs) {
    if ("ip_address" in payload.attrs) delete payload.attrs.ip_address;
    if ("user_agent" in payload.attrs) delete payload.attrs.user_agent;
  }
}

export function createSentryPrivacy(routeFiles: string[]) {
  const routes = new Set(
    routeFiles.map((file) => file.replaceAll(/^\.\/routes|\/\+[^/]+$/gu, "") || "/"),
  );

  return {
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      databaseQueryData: false,
      stackFrameVariables: false,
      frameContextLines: 0,
    },
    beforeBreadcrumb: () => null,
    integrations: (defaults) => [
      ...defaults,
      {
        name: "PitchouPrivacy",
        setup(client) {
          // This also covers SDK-generated error events, which can skip beforeSend.
          client.on("beforeSendEvent", (event, hint) => {
            sanitizeEvent(event, hint, routes, client.getOptions());
            if (hint) delete hint.attachments;
          });
          client.on("beforeEnvelope", (envelope) => {
            const [header, items] = envelope;
            if (header.trace) {
              header.trace = sanitizeSamplingContext(header.trace, routes, client.getOptions());
            }
            for (let index = items.length - 1; index >= 0; index--) {
              const [itemHeader, payload] = items[index];
              switch (itemHeader.type) {
                case "event":
                case "transaction":
                case "client_report":
                  break;
                case "session":
                case "sessions":
                  sanitizeSession(payload);
                  break;
                case "span": {
                  const span = sanitizeInpSpan(payload, routes, client.getOptions());
                  if (span) items[index] = [{ type: "span" }, span];
                  else items.splice(index, 1);
                  break;
                }
                default:
                  items.splice(index, 1);
              }
            }
          });
        },
      },
    ],
  } satisfies Pick<NodeOptions, "dataCollection" | "beforeBreadcrumb" | "integrations">;
}
