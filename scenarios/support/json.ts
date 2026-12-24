export type Mapping = Readonly<Record<string, unknown>>;

function isMapping(value: unknown): value is Mapping {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value itself if it is an object, otherwise an empty one: a missing part is reported by the assertions. */
export function mappingOf(value: unknown): Mapping {
  return isMapping(value) ? value : {};
}

/** The value itself if it is a text, otherwise the fallback. */
export function textOf(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function parseObject(json: string): Mapping {
  const value: unknown = JSON.parse(json);
  if (!isMapping(value)) throw new Error(`Expected a JSON object, got ${json.slice(0, 100)}`);
  return value;
}

export function parseObjects(json: string): Mapping[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value) || !value.every(isMapping)) {
    throw new Error(`Expected a JSON list of objects, got ${json.slice(0, 100)}`);
  }
  return value;
}

/** Changes a `package.json`. */
export function editManifest(edit: (manifest: Mapping) => Mapping): (current: string) => string {
  return (current) => `${JSON.stringify(edit(parseObject(current)), null, 2)}\n`;
}
