import type { RequestEvent } from "@sveltejs/kit";
import openApi from "./openapi.json";
import { parseDossierId } from "./read.ts";

const documentedEndpoints = new Set(
  Object.keys(openApi.paths).map((path) => "/api/v1" + path.replaceAll(/\{(\w+)\}/gu, "[$1]")),
);
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;

function uuidParam(value: string | undefined) {
  return value && uuid.test(value) ? value : undefined;
}

export function externalApiRequestTarget({
  route,
  params,
}: Pick<RequestEvent, "route" | "params">) {
  let endpoint: string | null = route.id;
  if (endpoint?.endsWith("/[resource]") && params.resource) {
    const resourceEndpoint = endpoint.replace("[resource]", params.resource);
    if (documentedEndpoints.has(resourceEndpoint)) endpoint = resourceEndpoint;
  }
  return {
    endpoint,
    dossierId: params.id ? parseDossierId(params.id) : undefined,
    groupeId: uuidParam(params.groupId),
    fileId: uuidParam(params.fileId),
  };
}
