import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRapprochementArguments } from "./args.mjs";

const sha = "a".repeat(64);
const keep = { STAGING_KEEP_DATABASE: "true" };

test("reads a production run, dry by default", () => {
  assert.deepEqual(parseRapprochementArguments(["--confirm-database=pitchou_1", "b.gz", sha], {}), {
    environment: "production",
    apply: false,
    path: "b.gz",
    sha256: sha,
    confirmDatabase: "pitchou_1",
  });
});

test("reads a staging run on a kept production copy", () => {
  assert.deepEqual(parseRapprochementArguments(["--staging", "--apply", "b.gz", sha], keep), {
    environment: "staging",
    apply: true,
    path: "b.gz",
    sha256: sha,
  });
});

test("refuses a staging database that the next start would wipe", () => {
  assert.throws(
    () => parseRapprochementArguments(["--staging", "b.gz", sha], {}),
    /STAGING_KEEP_DATABASE=true/u,
  );
});

test("requires exactly one target and nothing extra", () => {
  for (const argv of [
    ["b.gz", sha],
    ["--staging", "--confirm-database=pitchou_1", "b.gz", sha],
    ["--confirm-database=", "b.gz", sha],
    ["--staging", "b.gz", sha, "20"],
    ["--staging", "b.gz"],
  ])
    assert.throws(() => parseRapprochementArguments(argv, keep), /Usage/u, argv.join(" "));
});
