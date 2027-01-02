import { dossierFilesQuery } from "@pitchou/server/demarche-numerique/graphQLqueries/dossiers.ts";
import queryGraphQL from "@pitchou/server/demarche-numerique/queryGraphQL.ts";
import type { DossierDS88444 } from "@pitchou/types/demarche-numerique/apiSchema.ts";
import type { SynchronizationOptions } from "./preparation.ts";

const MAX_LOOKUPS = 20;
const LOOKUP_BUDGET_MS = 45_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function validFile(file: unknown) {
  return (
    isObject(file) &&
    typeof file.filename === "string" &&
    typeof file.contentType === "string" &&
    typeof file.checksum === "string" &&
    typeof file.url === "string" &&
    typeof file.createdAt === "string" &&
    Number.isFinite(Date.parse(file.createdAt)) &&
    typeof file.byteSizeBigInt === "string" &&
    /^\d+$/u.test(file.byteSizeBigInt)
  );
}

// An omitted files array must never be treated like an explicit removal.
function validFields(fields: unknown, root = true): boolean {
  return (
    Array.isArray(fields) &&
    fields.every((field) => {
      if (
        !isObject(field) ||
        typeof field.id !== "string" ||
        typeof field.label !== "string" ||
        typeof field.__typename !== "string"
      )
        return false;
      if (field.__typename === "PieceJustificativeChamp")
        return Array.isArray(field.files) && field.files.every(validFile);
      if (root && field.__typename === "RepetitionChamp")
        return (
          Array.isArray(field.rows) &&
          field.rows.every((row) => isObject(row) && validFields(row.champs, false))
        );
      return !("files" in field || "rows" in field);
    })
  );
}

function validTraitement(value: unknown) {
  return (
    isObject(value) &&
    typeof value.state === "string" &&
    typeof value.dateTraitement === "string" &&
    Number.isFinite(Date.parse(value.dateTraitement))
  );
}

// Refresh expiring file URLs before taking the shared dossier write lock.
// Leave unattempted numbers at the front. A persistent failure cannot monopolize the queue.
export async function retryDossiers(
  { apiToken, demarcheNumber, transaction }: SynchronizationOptions,
  pending: Set<number>,
): Promise<DossierDS88444[]> {
  const numbers = [...pending].slice(0, MAX_LOOKUPS);
  const existing = await transaction("dossier")
    .where({ source: "demarche_numerique", demarche_number: demarcheNumber })
    .whereIn("demarche_numerique_number", numbers)
    .select("demarche_numerique_number", "demarche_numerique_id");
  const ids = new Map(
    existing.map((row) => [Number(row.demarche_numerique_number), row.demarche_numerique_id]),
  );
  const signal = AbortSignal.timeout(LOOKUP_BUDGET_MS);
  const retries = new Map<number, DossierDS88444 | null>();
  const queue = numbers.values();
  async function load() {
    for (const number of queue) {
      if (signal.aborted) return;
      retries.set(number, null);
      const id = ids.get(number);
      if (!id) continue;
      const result = await queryGraphQL(apiToken, dossierFilesQuery, { number }, signal).catch(
        () => null,
      );
      const dossier = result?.dossier;
      if (
        dossier?.number === number &&
        dossier.demarche?.number === demarcheNumber &&
        dossier.id === id &&
        validFields(dossier.champs) &&
        validFields(dossier.annotations) &&
        Array.isArray(dossier.traitements) &&
        (dossier.motivationAttachment === null ||
          (validFile(dossier.motivationAttachment) &&
            dossier.traitements.length > 0 &&
            dossier.traitements.every(validTraitement)))
      ) {
        retries.set(number, dossier);
      }
    }
  }
  await Promise.all([load(), load()]);
  const dossiers: DossierDS88444[] = [];
  for (const [number, dossier] of retries) {
    pending.delete(number);
    if (dossier) dossiers.push(dossier);
    else pending.add(number);
  }
  return dossiers;
}
