import openApi from "../../src/lib/server/externalApi/openapi.json";

type Schema = Record<string, unknown>;

// Annotations that never constrain a value; "format" is documentation only in JSON Schema 2020-12.
const annotations = new Set(["description", "example", "format", "title"]);

function typeOf(value: unknown) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (Number.isInteger(value)) return "integer";
  return typeof value;
}

function resolve(reference: string): Schema {
  const prefix = "#/components/schemas/";
  if (!reference.startsWith(prefix)) throw new Error(`Unsupported $ref ${reference}`);
  const schema = (openApi.components.schemas as Record<string, Schema>)[
    reference.slice(prefix.length)
  ];
  if (!schema) throw new Error(`Unknown $ref ${reference}`);
  return schema;
}

function propertyErrors(value: Record<string, unknown>, properties: Schema, path: string) {
  return Object.entries(properties as Record<string, Schema>)
    .filter(([property]) => Object.hasOwn(value, property))
    .flatMap(([property, schema]) => schemaErrors(value[property], schema, `${path}.${property}`));
}

/**
 * Where a value breaks an OpenAPI schema, for the JSON Schema keywords the contract uses. Throws on
 * any other keyword rather than letting it pass unchecked.
 */
export function schemaErrors(value: unknown, schema: Schema, path = "$"): string[] {
  const errors: string[] = [];
  for (const [keyword, rule] of Object.entries(schema)) {
    if (annotations.has(keyword)) continue;
    switch (keyword) {
      case "$ref":
        errors.push(...schemaErrors(value, resolve(rule as string), path));
        break;
      case "type": {
        const allowed = [rule].flat() as string[];
        const actual = typeOf(value);
        if (!allowed.includes(actual) && !(actual === "integer" && allowed.includes("number")))
          errors.push(`${path}: ${actual} is not ${allowed.join(" or ")}`);
        break;
      }
      case "const":
        if (value !== rule) errors.push(`${path}: ${JSON.stringify(value)} is not ${rule}`);
        break;
      case "enum":
        if (!(rule as unknown[]).includes(value))
          errors.push(`${path}: ${JSON.stringify(value)} is not one of ${JSON.stringify(rule)}`);
        break;
      case "minimum":
        if (typeof value === "number" && value < (rule as number))
          errors.push(`${path}: ${value} < ${rule}`);
        break;
      case "maximum":
        if (typeof value === "number" && value > (rule as number))
          errors.push(`${path}: ${value} > ${rule}`);
        break;
      case "required":
        if (typeOf(value) === "object")
          errors.push(
            ...(rule as string[])
              .filter((property) => !Object.hasOwn(value as object, property))
              .map((property) => `${path}: missing ${property}`),
          );
        break;
      case "properties":
        if (typeOf(value) === "object")
          errors.push(...propertyErrors(value as Record<string, unknown>, rule as Schema, path));
        break;
      case "items":
        if (Array.isArray(value))
          value.forEach((item, index) =>
            errors.push(...schemaErrors(item, rule as Schema, `${path}[${index}]`)),
          );
        break;
      case "anyOf":
      case "oneOf": {
        const matches = (rule as Schema[]).filter(
          (option) => schemaErrors(value, option, path).length === 0,
        ).length;
        if (keyword === "anyOf" ? matches === 0 : matches !== 1)
          errors.push(`${path}: matches ${matches} of the ${keyword} schemas`);
        break;
      }
      default:
        throw new Error(`Unsupported schema keyword ${keyword} at ${path}`);
    }
  }
  return errors;
}

/** The documented schema of a GET path's successful JSON response. */
export function responseSchema(path: keyof typeof openApi.paths): Schema {
  const operation = (openApi.paths[path] as { get?: unknown }).get as {
    responses: { "200": { content: { "application/json": { schema: Schema } } } };
  };
  return operation.responses["200"].content["application/json"].schema;
}
