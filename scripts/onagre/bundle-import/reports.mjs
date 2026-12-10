import { pipeline } from "node:stream/promises";
import { parseReportArguments } from "./args.mjs";
import { storage } from "./storage.mjs";

// Lists the run reports of the app's private bucket, or prints one, with the app's own
// credentials and without an S3 command-line tool. See PRODUCTION.md.
const { environment, command, prefix, key } = parseReportArguments(process.argv.slice(2));
const objects = storage(process.env, environment);
try {
  if (command === "list")
    for await (const object of objects.listReports(prefix))
      console.log(`${object.LastModified.toISOString()}\t${object.Size}\t${object.Key}`);
  else await pipeline(await objects.readReport(key), process.stdout);
} finally {
  objects.close();
}
