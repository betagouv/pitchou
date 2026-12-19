import type { ChildProcess } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

export async function waitForKitReady(url: string, child: ChildProcess, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  // Another checkout may already respond at this URL while our child is starting.
  await waitForListener(url, child, timeoutMs);

  let lastError: unknown;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error("Application exited before readiness");
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (response.status < 500) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw new Error(`Kit server at ${url} did not start in ${timeoutMs}ms: ${String(lastError)}`);
}

function waitForListener(url: string, child: ChildProcess, timeoutMs: number) {
  return new Promise<void>((resolve, reject) => {
    function finish(error?: Error) {
      clearTimeout(timer);
      child.off("message", onMessage);
      child.off("exit", onExit);
      child.off("error", finish);
      if (error) reject(error);
      else resolve();
    }

    const onMessage = (address: unknown) =>
      finish(address === url ? undefined : new Error(`Application did not bind to ${url}`));
    const onExit = () => finish(new Error(`Application exited before readiness at ${url}`));
    const timer = setTimeout(() => finish(new Error(`Timed out waiting for ${url}`)), timeoutMs);
    child.once("message", onMessage).once("exit", onExit).once("error", finish);
  });
}
