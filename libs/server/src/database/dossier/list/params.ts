import { removeAccents } from "@pitchou/common/stringManipulation.ts";
import { readDossierSourceFilter } from "@pitchou/types/dossierSource.ts";

// Each term is matched against every demande's searchable text and every species name, and each
// filter value is bound as a parameter: bound what one request can ask for.
const MAX_SEARCH_LENGTH = 500;
const MAX_SEARCH_TERMS = 20;
const MAX_FILTER_VALUES = 200;
// PostgreSQL timestamps reach the year 294276; browsers' date inputs stop at 275760.
const MAX_YEAR = 275760;

/** A list URL that cannot be read, as opposed to values that simply match nothing. */
export class InvalidListParamsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidListParamsError";
  }
}

function readValues(params: URLSearchParams, name: string) {
  const values = [...new Set(params.getAll(name))];
  if (values.length > MAX_FILTER_VALUES)
    throw new InvalidListParamsError(`Trop de valeurs pour le filtre « ${name} ».`);
  return values;
}

/** A calendar day as date inputs write it (YYYY-MM-DD), or "" when absent. */
function readDay(params: URLSearchParams, name: string) {
  const value = params.get(name) ?? "";
  if (!value) return "";
  const [, year, month, day] =
    /^(\d{4}|[1-9]\d{4,5})-(\d{2})-(\d{2})$/u.exec(value)?.map(Number) ?? [];
  const date = new Date(0);
  if (year) date.setUTCFullYear(year, month - 1, day);
  if (
    !year ||
    year > MAX_YEAR ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    throw new InvalidListParamsError(`Date invalide pour le paramètre « ${name} ».`);
  return value;
}

/**
 * Keep the URL defaults identical to the list controls. Unknown categorical values match nothing;
 * too many values or an impossible date throw an InvalidListParamsError.
 */
export function readParams(params: URLSearchParams) {
  const departments = readValues(params, "departement").filter(Boolean);
  const selection = params.get("departements");
  const departmentSelection =
    selection === "all" || selection === "none"
      ? selection
      : departments.length > 0
        ? "custom"
        : selection === "custom"
          ? "none"
          : "all";
  const page = Number(params.get("page"));
  const pageSize = Number(params.get("pageSize"));
  const dateField = params.get("dateField");
  const sort = params.get("sort");
  return {
    source: readDossierSourceFilter(params.getAll("source")),
    terms: [
      ...new Set(
        removeAccents((params.get("q") ?? "").slice(0, MAX_SEARCH_LENGTH))
          .toLowerCase()
          .split(/[^\p{L}\p{N}]+/u)
          .filter(Boolean),
      ),
    ].slice(0, MAX_SEARCH_TERMS),
    phase: readValues(params, "phase"),
    activite: readValues(params, "activite"),
    espece: readValues(params, "espece"),
    action: readValues(params, "action"),
    departments,
    departmentSelection,
    france: params.get("localisation") === "france",
    instructeur: readValues(params, "instructeur"),
    nouveaute: params.get("nouveaute"),
    actionInstructeur: params.get("actionInstructeur") === "1",
    enjeu: params.get("enjeu") === "1",
    decision: removeAccents(params.get("decision")?.trim() ?? "").toLowerCase(),
    decisionAbsente: params.get("decisionAbsente") === "1",
    avisManquant: params.get("avisManquant") === "1",
    especesAbsente: params.get("especesAbsente") === "1",
    dateField: ["phaseStart", "lastModified", "nextDue"].includes(dateField ?? "")
      ? dateField!
      : "deposit",
    dateStart: readDay(params, "from"),
    dateEnd: readDay(params, "to"),
    timeZone: readTimeZone(params.get("timeZone")),
    sort: ["lastModified", "nextDueDate"].includes(sort ?? "") ? sort! : "depositDate",
    // Without an explicit sort, readDossiersQuery always uses the default descending order.
    order: params.has("sort") && params.get("order") === "asc" ? "asc" : "desc",
    page: Number.isSafeInteger(page) && page >= 1 ? page : 1,
    pageSize: [10, 25, 50, 100].includes(pageSize) ? pageSize : 10,
  };
}

function readTimeZone(value: string | null) {
  try {
    const zone = new Intl.DateTimeFormat("en", { timeZone: value ?? "UTC" }).resolvedOptions()
      .timeZone;
    return /^(?:UTC|[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+)$/u.test(zone) ? zone : "UTC";
  } catch {
    return "UTC";
  }
}

export type ListParams = ReturnType<typeof readParams>;

/** A JSON column whose value is not an array (null, object…) holds no element instead of failing. */
export function jsonArraySql(column: string) {
  return `(case when json_typeof(${column}) = 'array' then ${column} else '[]'::json end)`;
}

/** PostgreSQL's NFD decomposition matches removeAccents without requiring an extension. */
export function normalizedSql(expression: string) {
  return `lower(regexp_replace(normalize(coalesce(${expression}, ''), NFD), '[\u0300-\u036F]', '', 'g'))`;
}
