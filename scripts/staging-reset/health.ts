import { admin, instructeur, runningWeb, type App, type Command } from "./scalingo.ts";

export async function healthy(app: App) {
  const url =
    app === admin
      ? "https://staging.admin.pitchou.incubateur.net/"
      : "https://staging.pitchou.incubateur.net/";
  try {
    const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    await response.body?.cancel();
    if (app === instructeur) return response.status === 200;
    const location = new URL(response.headers.get("location") ?? "", url);
    return (
      response.status === 302 &&
      location.origin === new URL(url).origin &&
      location.pathname === "/auth/login"
    );
  } catch {
    return false;
  }
}

export async function waitForHealth(
  cli: Command,
  app: App,
  count: number,
  probe: typeof healthy,
  wait: () => Promise<void>,
  previous: string[] = [],
) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const web = runningWeb(cli, app);
    if (
      web.length === count &&
      web.every((start) => !previous.includes(start)) &&
      (await probe(app))
    )
      return;
    await wait();
  }
  throw new Error(`Health check failed on ${app}.`);
}
