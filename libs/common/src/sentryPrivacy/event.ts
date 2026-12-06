import type { Event, EventHint, Exception, StackFrame } from "@sentry/sveltekit";
import {
  type ReleaseOptions,
  httpMethod,
  httpStatus,
  routeLabel,
  sanitizeMeasurements,
  sanitizeSpan,
  sanitizeTrace,
  spanHttpStatus,
  spanRoute,
} from "./trace.ts";

// Keep the asset path for source map lookup. Drop external origins, URL parameters, and local paths.
function sourceFile(value: string | undefined) {
  const filename = value?.split(/[?#]/u, 1)[0]?.replace(/^https?:\/\/[^/]+/iu, "");
  if (!filename) return undefined;
  if (filename === "/docs/style/dsfr/dsfr.module.js") return filename;
  if (/^node:(?:internal\/)?[\w/.-]+$/u.test(filename)) return filename;
  if (/(?:^|\/)\.\.(?:\/|$)/u.test(filename)) return undefined;
  // Sentry rewrites the SvelteKit and adapter-node server entry paths relative to build/server.
  if (
    /^app:\/\/\/(?:index|internal|adapter-index|adapter-env|handler|start)\.js$/u.test(filename)
  ) {
    return filename;
  }
  return /^(?:app:\/\/\/(?:chunks|entries|src)\/|\/(?:_app\/immutable|src)\/)[\w/.[\]()-]*\.(?:[cm]?js|tsx?|svelte)$/u.test(
    filename,
  )
    ? filename
    : undefined;
}

function sanitizeFrame(frame: StackFrame): StackFrame {
  return {
    filename: sourceFile(frame.filename),
    function:
      frame.function && /^(?:async )?(?:[\w$.]+|<anonymous>|\?)$/u.test(frame.function)
        ? frame.function
        : undefined,
    lineno: frame.lineno,
    colno: frame.colno,
    in_app: frame.in_app,
  };
}

function sanitizeException(exception: Exception): Exception {
  const mechanism = exception.mechanism;
  return {
    type:
      exception.type && /^[a-zA-Z_$][\w$]{0,79}$/u.test(exception.type) ? exception.type : "Error",
    value: "[redacted]",
    stacktrace: exception.stacktrace && { frames: exception.stacktrace.frames?.map(sanitizeFrame) },
    mechanism: mechanism && {
      type: /^(?:generic|onerror|onunhandledrejection|auto\.[a-z_.]+)$/u.test(mechanism.type)
        ? mechanism.type
        : "generic",
      handled: mechanism.handled,
      synthetic: mechanism.synthetic,
      exception_id: mechanism.exception_id,
      parent_id: mechanism.parent_id,
      is_exception_group: mechanism.is_exception_group,
    },
  };
}

export function sanitizeEvent(
  event: Event,
  hint: EventHint | undefined,
  routes: ReadonlySet<string>,
  options: ReleaseOptions,
) {
  const trace = event.contexts?.trace;
  const transaction = routeLabel(event.transaction, routes) ?? spanRoute(trace?.data, routes);
  const originalError = hint?.originalException;
  const status =
    httpStatus(event.contexts?.response?.status_code) ??
    spanHttpStatus(trace?.data) ??
    (originalError instanceof Error && "status" in originalError
      ? httpStatus(originalError.status)
      : undefined);
  const method = httpMethod(event.request?.method);
  const images = event.debug_meta?.images?.flatMap((image) => {
    if (image.type !== "sourcemap" || !/^[a-f\d-]{36}$/iu.test(image.debug_id)) return [];
    const codeFile = sourceFile(image.code_file);
    return codeFile ? [{ type: image.type, debug_id: image.debug_id, code_file: codeFile }] : [];
  });

  const safe: Event = {
    type: event.type,
    event_id: event.event_id,
    timestamp: event.timestamp,
    start_timestamp: event.start_timestamp,
    level: event.level,
    platform: event.platform,
    release: options.release,
    environment: options.environment || "production",
    dist: options.dist,
    transaction: transaction ?? (event.type === "transaction" ? "Unknown route" : undefined),
    transaction_info:
      event.type === "transaction" ? { source: transaction ? "route" : "custom" } : undefined,
    exception: event.exception
      ? { values: event.exception.values?.map(sanitizeException) }
      : undefined,
    message: !event.exception && event.message ? "[redacted]" : undefined,
    contexts: {
      trace: trace && sanitizeTrace(trace, routes),
      response: status === undefined ? undefined : { status_code: status },
    },
    request: method ? { method } : undefined,
    spans: event.spans?.map((span) => sanitizeSpan(span, routes)),
    measurements:
      event.type === "transaction" && trace?.op === "pageload"
        ? sanitizeMeasurements(event.measurements)
        : undefined,
    debug_meta: images?.length ? { images } : undefined,
    sdkProcessingMetadata: {
      dynamicSamplingContext: event.sdkProcessingMetadata?.dynamicSamplingContext,
    },
  };

  for (const key of Object.keys(event)) Reflect.deleteProperty(event, key);
  Object.assign(event, safe);
}
