/** Hand-written parsers for data the app does not control (Meta's answers, rows read back from D1). */

export type JsonObject = Record<string, unknown>;

export function readObject(value: unknown, what: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${what}: expected an object, got ${describe(value)}`);
  }
  return Object.fromEntries(Object.entries(value));
}

export function readArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${what}: expected a list, got ${describe(value)}`);
  return value.map((entry: unknown) => entry);
}

export function readString(object: JsonObject, key: string, what: string): string {
  const value = object[key];
  if (typeof value !== "string") throw new Error(`${what}: "${key}" is not text (${describe(value)})`);
  return value;
}

export function readOptionalString(object: JsonObject, key: string, what: string): string | null {
  if (object[key] === undefined || object[key] === null) return null;
  return readString(object, key, what);
}

export function readNumber(object: JsonObject, key: string, what: string): number {
  const value = object[key];
  if (typeof value !== "number") throw new Error(`${what}: "${key}" is not a number (${describe(value)})`);
  return value;
}

export function readOptionalBoolean(object: JsonObject, key: string, what: string): boolean | null {
  const value = object[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "boolean") throw new Error(`${what}: "${key}" is not true/false (${describe(value)})`);
  return value;
}

export function readStringList(object: JsonObject, key: string, what: string): string[] {
  return readArray(object[key], `${what} "${key}"`).map((entry, index) => {
    if (typeof entry !== "string") throw new Error(`${what}: "${key}"[${String(index)}] is not text`);
    return entry;
  });
}

function describe(value: unknown): string {
  if (value === undefined) return "nothing";
  const text = JSON.stringify(value);
  return text.length > 80 ? `${text.slice(0, 80)}…` : text;
}
