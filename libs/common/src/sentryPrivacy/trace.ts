import type { Event } from "@sentry/sveltekit";
import { svelteKitHookStatusAttribute } from "../sentryResponse.ts";

type Trace = NonNullable<NonNullable<Event["contexts"]>["trace"]>;
type Span = NonNullable<Event["spans"]>[number];
type StandaloneSpan = Partial<ReturnType<typeof import("@sentry/sveltekit").spanToJSON>>;
type SpanData = Record<string, unknown>;
type TraceFields = Pick<
  Trace,
  "trace_id" | "span_id" | "parent_span_id" | "op" | "status" | "data"
>;
export type ReleaseOptions = { environment?: string; release?: string; dist?: string };

const httpMethods = /^(?:GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS|CONNECT|TRACE)$/u;
const spanOperations =
  /^(?:http\.(?:client|server)|pageload|navigation|resource\.(?:script|link|css|img|image|font|other|fetch|xmlhttprequest)|ui\.(?:long-task|interaction\.(?:click|hover)|sveltekit\.routing)|db(?:\.(?:query|sql\.query))?|function\.sveltekit\.(?:resolve|load|form_action|remote|handle))$/u;
const spanStatuses =
  /^(?:ok|cancelled|unknown|invalid_argument|deadline_exceeded|not_found|already_exists|permission_denied|resource_exhausted|failed_precondition|aborted|out_of_range|unimplemented|internal_error|unavailable|data_loss|unauthenticated|unknown_error)$/u;

// These measurements and units come from the Sentry browser SDK's pageload instrumentation.
const browserMeasurementUnits = {
  cls: "",
  lcp: "millisecond",
  fp: "millisecond",
  fcp: "millisecond",
  ttfb: "millisecond",
  "ttfb.requestTime": "millisecond",
  "connection.rtt": "millisecond",
};

export function sanitizeMeasurements(measurements: Event["measurements"]): Event["measurements"] {
  if (!measurements) return undefined;
  const safe: NonNullable<Event["measurements"]> = {};
  for (const [name, unit] of Object.entries(browserMeasurementUnits)) {
    const value = measurements[name]?.value;
    if (typeof value === "number" && Number.isFinite(value)) safe[name] = { value, unit };
  }
  return Object.keys(safe).length > 0 ? safe : undefined;
}

export function httpMethod(value: unknown) {
  return typeof value === "string" && httpMethods.test(value) ? value : undefined;
}

export function httpStatus(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined;
}

export function spanHttpStatus(data: SpanData | undefined) {
  return httpStatus(data?.["http.response.status_code"]) ?? httpStatus(data?.["http.status_code"]);
}

export function routeLabel(value: unknown, routes: ReadonlySet<string>) {
  if (typeof value !== "string") return undefined;
  if (routes.has(value)) return value;
  const space = value.indexOf(" ");
  if (space > 0 && httpMethod(value.slice(0, space)) && routes.has(value.slice(space + 1))) {
    return value;
  }
}

export function spanRoute(data: SpanData | undefined, routes: ReadonlySet<string>) {
  return routeLabel(data?.["http.route"], routes) ?? routeLabel(data?.["url.template"], routes);
}

function operation(value: string | undefined) {
  return value && spanOperations.test(value) ? value : undefined;
}

function status(value: string | undefined) {
  return value && spanStatuses.test(value) ? value : undefined;
}

function sanitizeSpanData(data: SpanData | undefined, routes: ReadonlySet<string>) {
  const method = httpMethod(data?.["http.request.method"]) ?? httpMethod(data?.["http.method"]);
  const route = spanRoute(data, routes);
  return {
    "http.request.method": method,
    "http.response.status_code": spanHttpStatus(data),
    [svelteKitHookStatusAttribute]: httpStatus(data?.[svelteKitHookStatusAttribute]),
    "http.route": route,
  };
}

export function sanitizeTrace(trace: TraceFields, routes: ReadonlySet<string>) {
  return {
    trace_id: trace.trace_id,
    span_id: trace.span_id,
    parent_span_id: trace.parent_span_id,
    op: operation(trace.op),
    status: status(trace.status),
    data: sanitizeSpanData(trace.data, routes),
  };
}

export function sanitizeSpan(span: Span, routes: ReadonlySet<string>): Span {
  const trace = sanitizeTrace(span, routes);
  return {
    ...trace,
    description:
      trace.op === "ui.sveltekit.routing"
        ? "SvelteKit Route Change"
        : (routeLabel(span.description, routes) ?? spanRoute(span.data, routes) ?? trace.op),
    start_timestamp: span.start_timestamp,
    timestamp: span.timestamp,
    exclusive_time: span.exclusive_time,
  };
}

function spanId(value: unknown) {
  return typeof value === "string" && /^[a-f\d]{16}$/u.test(value) ? value : undefined;
}

export function sanitizeInpSpan(
  payload: unknown,
  routes: ReadonlySet<string>,
  options: ReleaseOptions,
) {
  if (!payload || typeof payload !== "object") return undefined;
  const span = payload as StandaloneSpan;
  const { op, trace_id, start_timestamp, timestamp } = span;
  const id = spanId(span.span_id);
  const route = span.data?.transaction;
  const measurement = span.measurements?.inp;
  if (
    span.origin !== "auto.http.browser.inp" ||
    typeof op !== "string" ||
    !/^ui\.interaction\.(?:click|hover|drag|press)$/u.test(op) ||
    typeof route !== "string" ||
    !routes.has(route) ||
    typeof trace_id !== "string" ||
    !/^[a-f\d]{32}$/u.test(trace_id) ||
    !id ||
    typeof start_timestamp !== "number" ||
    !Number.isFinite(start_timestamp) ||
    start_timestamp <= 0 ||
    typeof timestamp !== "number" ||
    !Number.isFinite(timestamp) ||
    timestamp < start_timestamp ||
    measurement?.unit !== "millisecond" ||
    typeof measurement.value !== "number" ||
    !Number.isFinite(measurement.value) ||
    measurement.value < 0 ||
    measurement.value > 60_000
  )
    return undefined;

  const segmentId = spanId(span.segment_id);
  return {
    data: { transaction: route, release: options.release, environment: options.environment },
    description: "Interaction to Next Paint",
    op,
    origin: "auto.http.browser.inp",
    trace_id,
    span_id: id,
    parent_span_id: spanId(span.parent_span_id),
    segment_id: segmentId,
    is_segment: span.is_segment === true && segmentId === id ? true : undefined,
    start_timestamp,
    timestamp,
    measurements: { inp: { value: measurement.value, unit: "millisecond" } },
  } satisfies StandaloneSpan;
}

function samplingNumber(value: unknown) {
  return typeof value === "string" && /^(?:0(?:\.\d{1,20})?|1(?:\.0{1,20})?)$/u.test(value)
    ? value
    : undefined;
}

export function sanitizeSamplingContext(
  value: unknown,
  routes: ReadonlySet<string>,
  options: ReleaseOptions,
) {
  if (!value || typeof value !== "object") return undefined;
  const context = value as Record<string, unknown>;
  if (
    typeof context.trace_id !== "string" ||
    !/^[a-f\d]{32}$/iu.test(context.trace_id) ||
    typeof context.public_key !== "string" ||
    !/^[a-f\d]{32}$/iu.test(context.public_key)
  )
    return undefined;

  return {
    trace_id: context.trace_id,
    public_key: context.public_key,
    sample_rate: samplingNumber(context.sample_rate),
    sample_rand: samplingNumber(context.sample_rand),
    sampled:
      context.sampled === "true" || context.sampled === "false" ? context.sampled : undefined,
    transaction: routeLabel(context.transaction, routes),
    release: options.release,
    environment: options.environment || "production",
  };
}
