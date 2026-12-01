const reportIntervalMs = 60_000;

function positiveIntegerEnv(name: string, fallback: number) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

export function createExternalApiRateLimiter(
  requestsPerSecond = positiveIntegerEnv("EXTERNAL_API_REQUESTS_PER_SECOND", 5),
  burst = positiveIntegerEnv("EXTERNAL_API_REQUEST_BURST", 10),
) {
  // A request costs 1,000 credits. Elapsed milliseconds refill those credits.
  const capacity = burst * 1000;
  let credits = capacity;
  let lastRefill = performance.now();
  let blocked = 0;

  return () => {
    const now = performance.now();
    credits = Math.min(capacity, credits + (now - lastRefill) * requestsPerSecond);
    lastRefill = now;
    if (credits >= 1000) {
      credits -= 1000;
      return true;
    }

    blocked += 1;
    if (blocked === 1) {
      setTimeout(() => {
        console.info(
          JSON.stringify({ event: "external_api_rate_limit", blocked, windowSeconds: 60 }),
        );
        blocked = 0;
      }, reportIntervalMs).unref();
    }
    return false;
  };
}
