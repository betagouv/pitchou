import { ChildProcess } from "node:child_process";
import { afterEach, expect, test, vi } from "vitest";
import { waitForKitReady } from "./kitReadiness.ts";

const url = "http://127.0.0.1:32649";

afterEach(() => {
  vi.restoreAllMocks();
});

test("an existing server cannot satisfy readiness when the new child exits", async () => {
  const probe = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("other checkout"));
  const child = new ChildProcess();
  const ready = waitForKitReady(url, child);
  child.emit("exit", 1, null);
  await expect(ready).rejects.toThrow("Application exited before readiness");
  expect(probe).not.toHaveBeenCalled();
});

test("the HTTP probe is skipped when the child binds to another port", async () => {
  const probe = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  const child = new ChildProcess();
  const ready = waitForKitReady(url, child);
  child.emit("message", "http://127.0.0.1:32650");
  await expect(ready).rejects.toThrow("Application did not bind");
  expect(probe).not.toHaveBeenCalled();
});

test("a silent child times out and releases its listeners", async () => {
  const child = new ChildProcess();
  await expect(waitForKitReady(url, child, 10)).rejects.toThrow("Timed out");
  expect(child.listenerCount("message")).toBe(0);
  expect(child.listenerCount("exit")).toBe(0);
  expect(child.listenerCount("error")).toBe(0);
});

test("the HTTP probe waits for the child's bound address", async () => {
  const probe = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  const child = new ChildProcess();
  const ready = waitForKitReady(url, child);
  expect(probe).not.toHaveBeenCalled();
  child.emit("message", url);
  await ready;
  expect(probe).toHaveBeenCalledWith(url, expect.anything());
});
