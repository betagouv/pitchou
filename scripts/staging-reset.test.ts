import { strict as assert } from "node:assert";
import { test } from "node:test";
import { resetStaging } from "./staging-reset.ts";
import { readFileSync } from "node:fs";
import { healthy } from "./staging-reset/health.ts";
import { admin, instructeur, type Command } from "./staging-reset/scalingo.ts";

function cronTable() {
  const { jobs } = JSON.parse(readFileSync(new URL("../cron.json", import.meta.url), "utf8")) as {
    jobs: { command: string }[];
  };
  return [
    "│ COMMAND │ SIZE │ LAST EXECUTION │ NEXT EXECUTION │",
    ...jobs.map((job) => `│ ${job.command} │ M │ date │ date │`),
  ].join("\n");
}

function fixture(failure = "") {
  const count = { [admin]: 1, [instructeur]: 2 };
  const writes: string[] = [];
  let pause = "";
  let checked = false;
  const cli: Command = (app, cmd, arg, value) => {
    assert.ok(app === admin || app === instructeur);
    if (cmd === "cron-tasks")
      return failure === "old scheduler"
        ? cronTable().replace("$PITCHOU_STAGING_RESET", "")
        : cronTable();
    if (cmd === "deployments") {
      const changed =
        (failure === "rollback" && writes.includes("probe " + admin)) ||
        (failure === "deploying" && checked) ||
        (failure === "different" && app === admin);
      const ref = (changed ? "b" : "a").repeat(40);
      return (
        "│ ID │ DATE │ DURATION │ USER │ GIT REF │ STATUS │ IMAGE SIZE │\n" +
        `│ id │ date │ 1m │ user │ ${ref} │ success │ 1 GiB │`
      );
    }
    if (cmd === "env-get") {
      if (arg === "PUBLIC_PITCHOU_ENV") return failure === "production" ? "production" : "staging";
      if (arg === "PITCHOU_APP") return app === admin ? "admin" : "instructeur";
      assert.equal(arg, "PITCHOU_STAGING_RESET");
      return failure === "lost pause" ? "other" : pause;
    }
    if (cmd === "scale" && !arg)
      return `│ NAME │ AMOUNT │ SIZE │ COMMAND │\n│ web │ ${count[app]} │ M │ bash scripts/start.sh │`;
    if (cmd === "ps") {
      if (failure === "missing table" && pause) return "";
      const date = writes.includes("env-unset") && failure !== "no restart" ? "after" : "before";
      const processes = Array.from(
        { length: count[app] },
        (_, i) => `│ web-${i + 1} │ running │ bash scripts/start.sh │ M │ ${date} │`,
      );
      if (failure === "busy" || (failure === "late job" && pause))
        processes.push("│ one-off-1 │ running │ worker │ S │ date │");
      return [
        "┌────┐",
        "│ NAME │ STATUS │ COMMAND │ SIZE │ CREATED AT │",
        ...processes,
        "└────┘",
      ].join("\n");
    }
    if (cmd === "scale") {
      assert.equal(arg, "--synchronous");
      writes.push(app + " " + value);
      count[app] = Number(value.split(":")[1]);
      return "";
    }
    if (app === admin && cmd === "run" && value.endsWith("staging.ts check-admin"))
      return failure === "admin database" ? "" : "pitchou-staging check-admin complete";
    assert.equal(app, instructeur);
    if (cmd === "run") {
      assert.equal(arg, "--silent");
      if (value.endsWith("staging.ts check")) {
        checked = true;
        return failure === "old image" ? "" : "pitchou-staging check complete";
      }
      assert.ok(checked && pause);
      assert.ok(
        value.endsWith("staging.ts reset --confirm=pitchou-staging --maintenance=" + pause),
      );
      writes.push("reset");
      return failure === "reset" ? "interrupted" : "pitchou-staging reset complete";
    }
    assert.equal(arg.split("=")[0], "PITCHOU_STAGING_RESET");
    assert.ok(cmd === "env-set" || cmd === "env-unset");
    pause = arg.split("=")[1] ?? "";
    writes.push(cmd);
    return "";
  };
  const run = () =>
    resetStaging(
      cli,
      async () => failure !== "cancel",
      async (app) => {
        writes.push("probe " + app);
        return failure !== "health";
      },
      async () => {},
    );
  return { writes, run };
}

const stop = [admin + " web:0", instructeur + " web:0", "env-set"];
test("restores web counts in order and checks both apps before resuming the scheduler", async () => {
  const { run, writes } = fixture();
  await run();
  assert.deepEqual(writes, [
    ...stop,
    "reset",
    instructeur + " web:2",
    "probe " + instructeur,
    admin + " web:1",
    "probe " + admin,
    "env-unset",
    "probe " + instructeur,
    "probe " + admin,
  ]);
});
for (const reason of [
  "cancel",
  "busy",
  "old scheduler",
  "admin database",
  "old image",
  "different",
  "deploying",
  "production",
]) {
  test("no changes before safe preflight: " + reason, async () => {
    const { run, writes } = fixture(reason);
    await assert.rejects(run);
    assert.deepEqual(writes, []);
  });
}
for (const reason of ["lost pause", "missing table", "late job", "reset"]) {
  test("stays stopped on " + reason, async () => {
    const { run, writes } = fixture(reason);
    await assert.rejects(run);
    assert.deepEqual(writes, reason === "reset" ? [...stop, "reset"] : stop);
  });
}
test("a failed readiness check has bounded retries and leaves jobs paused", async () => {
  const { run, writes } = fixture("health");
  await assert.rejects(run, /Health check failed/u);
  assert.deepEqual(writes, [
    ...stop,
    "reset",
    instructeur + " web:2",
    ...Array.from({ length: 30 }, () => "probe " + instructeur),
  ]);
});
test("only accepts the expected home page and same-origin admin login redirect", async (t) => {
  let response = new Response(null, { status: 200 });
  t.mock.method(globalThis, "fetch", async () => response);
  assert.equal(await healthy(instructeur), true);
  assert.equal(await healthy(admin), false);
  response = Response.redirect("https://example.org/auth/login", 302);
  assert.equal(await healthy(admin), false);
  response = Response.redirect(
    "https://staging.admin.pitchou.incubateur.net/auth/login?redirectTo=%2F",
    302,
  );
  assert.equal(await healthy(admin), true);
});

test("a rollback while restoring Admin blocks removal of the maintenance pause", async () => {
  const { run, writes } = fixture("rollback");
  await assert.rejects(run, /same staging revision/u);
  assert.equal(writes.at(-1), "probe " + admin);
});
test("an old healthy web process cannot stand in for the restarted app", async () => {
  const { run, writes } = fixture("no restart");
  await assert.rejects(run, /Health check failed/u);
  assert.equal(writes.at(-1), "env-unset");
});
