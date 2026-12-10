import test from "node:test";
import assert from "node:assert/strict";
import { parseArguments, parseReportArguments } from "./args.mjs";

const sha = "a".repeat(64);

test("the staging reviewer is optional", () => {
  assert.deepEqual(parseArguments(["bundle.gz", sha], "staging"), {
    apply: false,
    path: "bundle.gz",
    sha256: sha,
    reviewerEmail: undefined,
    limit: undefined,
  });
  assert.deepEqual(parseArguments(["bundle.gz", sha, "20"], "staging").limit, 20);
  assert.deepEqual(parseArguments(["--apply", "bundle.gz", sha], "staging").apply, true);
  const withReviewer = parseArguments(["bundle.gz", sha, "reviewer@example.test", "5"], "staging");
  assert.equal(withReviewer.reviewerEmail, "reviewer@example.test");
  assert.equal(withReviewer.limit, 5);
});

test("invalid staging arguments are refused", () => {
  for (const argv of [
    [],
    ["bundle.gz"],
    ["--apply", "bundle.gz", sha, "20"],
    ["bundle.gz", sha, "0"],
    ["bundle.gz", sha, "reviewer@example.test", "5", "extra"],
    ["bundle.gz", sha, "not-a-limit"],
    ["--confirm-database=pitchou", "bundle.gz", sha],
  ])
    assert.throws(() => parseArguments(argv, "staging"), /Usage: staging-import/u);
  assert.throws(() => parseArguments(["bundle.gz", sha], undefined), /Unsupported/u);
});

test("a production import requires the confirmed database and grants no reviewer", () => {
  assert.deepEqual(
    parseArguments(["--confirm-database=pitchou_1234", "bundle.gz", sha, "20"], "production"),
    {
      apply: false,
      path: "bundle.gz",
      sha256: sha,
      reviewerEmail: undefined,
      limit: 20,
      confirmDatabase: "pitchou_1234",
    },
  );
  assert.equal(
    parseArguments(["--apply", "bundle.gz", sha, "--confirm-database=pitchou_1234"], "production")
      .apply,
    true,
  );
  for (const argv of [
    ["bundle.gz", sha],
    ["--confirm-database=", "bundle.gz", sha],
    ["--confirm-database=a", "--confirm-database=b", "bundle.gz", sha],
    ["--confirm-database=pitchou_1234", "--apply", "bundle.gz", sha, "20"],
  ])
    assert.throws(() => parseArguments(argv, "production"), /Usage: production-import/u);
  assert.throws(
    () =>
      parseArguments(
        ["--confirm-database=pitchou_1234", "bundle.gz", sha, "reviewer@example.test"],
        "production",
      ),
    /grants no reviewer access/u,
  );
});

test("the report command lists or prints run reports only", () => {
  assert.deepEqual(parseReportArguments(["production", "list"]), {
    environment: "production",
    command: "list",
    prefix: "onagre-import/",
  });
  assert.deepEqual(parseReportArguments(["staging", "list", sha]), {
    environment: "staging",
    command: "list",
    prefix: `onagre-import/${sha}/`,
  });
  const key = `onagre-import/${sha}/apply-2026-12-10T19-40-00.000Z.json`;
  assert.deepEqual(parseReportArguments(["production", "get", key]), {
    environment: "production",
    command: "get",
    key,
  });
  const dryRun = key.replace("apply", "dry-run");
  assert.equal(parseReportArguments(["staging", "get", dryRun]).key, dryRun);
  for (const argv of [
    [],
    ["production"],
    ["development", "list"],
    ["production", "delete", key],
    ["production", "list", "not-a-sha"],
    ["production", "list", sha, "extra"],
    ["production", "get"],
    ["production", "get", `files/${sha}`],
    ["production", "get", "onagre-import/../files/1"],
    ["production", "get", `onagre-import/${sha}/apply-latest.json`],
    ["production", "get", key, "extra"],
  ])
    assert.throws(() => parseReportArguments(argv), /Usage: reports\.mjs/u, JSON.stringify(argv));
});
