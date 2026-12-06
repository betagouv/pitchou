export const svelteKitHookStatusAttribute = "sveltekit.handle.response.status_code";

type RequestWithTracing = {
  event: {
    tracing?: {
      enabled: boolean;
      root: { setAttribute(name: string, value: number): unknown };
    };
  };
};

export function withSentryResponseStatus<Input extends RequestWithTracing>(
  handle: (input: Input) => Response | Promise<Response>,
) {
  return async (input: Input) => {
    const response = await handle(input);
    const tracing = input.event.tracing;
    // Kit can still rewrite the response after ending this span.
    if (tracing?.enabled) tracing.root.setAttribute(svelteKitHookStatusAttribute, response.status);
    return response;
  };
}
