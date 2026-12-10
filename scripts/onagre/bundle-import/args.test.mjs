import test from "node:test";
import assert from "node:assert/strict";
import { parseArguments } from "./args.mjs";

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
