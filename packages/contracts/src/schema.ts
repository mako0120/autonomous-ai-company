// Strict validator for the JSON Schema subset used by openapi.json.
// Any keyword outside SUPPORTED makes validation fail closed, so the contract
// cannot silently grow constraints this validator ignores.

export type Schema = Record<string, unknown>;

const SUPPORTED = new Set([
  'type', 'properties', 'required', 'additionalProperties', 'items', 'uniqueItems',
  'enum', 'const', 'minLength', 'maxLength', 'pattern', 'format', 'minimum', 'maximum',
  'oneOf', '$ref', 'description',
]);

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/;

export function resolveRef(root: Schema, ref: string): Schema {
  if (!ref.startsWith('#/')) throw new Error(`unsupported $ref ${ref}`);
  let node: unknown = root;
  for (const key of ref.slice(2).split('/')) {
    if (!node || typeof node !== 'object' || !Object.hasOwn(node, key)) throw new Error(`unresolved $ref ${ref}`);
    node = (node as Record<string, unknown>)[key];
  }
  return node as Schema;
}

/** Returns a list of error paths; empty means valid. */
export function validate(schema: Schema, data: unknown, root: Schema, path = '$'): string[] {
  for (const k of Object.keys(schema)) {
    if (!SUPPORTED.has(k)) return [`${path}: unsupported schema keyword ${k}`];
  }
  if (typeof schema.$ref === 'string') return validate(resolveRef(root, schema.$ref), data, root, path);
  if (Array.isArray(schema.oneOf)) {
    const matching = (schema.oneOf as Schema[]).filter((s) => validate(s, data, root, path).length === 0).length;
    return matching === 1 ? [] : [`${path}: expected exactly one oneOf branch, matched ${matching}`];
  }
  const errors: string[] = [];
  if ('const' in schema && data !== schema.const) errors.push(`${path}: must equal ${JSON.stringify(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(data)) errors.push(`${path}: not in enum`);
  switch (schema.type) {
    case 'string': {
      if (typeof data !== 'string') return [...errors, `${path}: expected string`];
      const len = [...data].length; // code points, as JSON Schema specifies
      if (len < ((schema.minLength as number) ?? 0)) errors.push(`${path}: too short`);
      if (len > ((schema.maxLength as number) ?? Infinity)) errors.push(`${path}: too long`);
      if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(data)) errors.push(`${path}: pattern`);
      if (schema.format === 'date-time' && (!DATE_TIME.test(data) || Number.isNaN(Date.parse(data)))) errors.push(`${path}: date-time`);
      else if (schema.format !== undefined && schema.format !== 'date-time') errors.push(`${path}: unsupported format`);
      break;
    }
    case 'integer':
      if (!Number.isSafeInteger(data)) return [...errors, `${path}: expected safe integer`];
      if ((data as number) < ((schema.minimum as number) ?? -Infinity)) errors.push(`${path}: below minimum`);
      if ((data as number) > ((schema.maximum as number) ?? Infinity)) errors.push(`${path}: above maximum`);
      break;
    case 'boolean':
      if (typeof data !== 'boolean') errors.push(`${path}: expected boolean`);
      break;
    case 'array': {
      if (!Array.isArray(data)) return [...errors, `${path}: expected array`];
      if (schema.uniqueItems && new Set(data.map((v) => JSON.stringify(v))).size !== data.length) errors.push(`${path}: duplicate items`);
      data.forEach((v, i) => errors.push(...validate(schema.items as Schema, v, root, `${path}[${i}]`)));
      break;
    }
    case 'object': {
      if (!data || typeof data !== 'object' || Array.isArray(data)) return [...errors, `${path}: expected object`];
      const props = (schema.properties ?? {}) as Record<string, Schema>;
      for (const k of (schema.required as string[]) ?? []) if (!Object.hasOwn(data, k)) errors.push(`${path}.${k}: required`);
      for (const [k, v] of Object.entries(data)) {
        if (Object.hasOwn(props, k)) errors.push(...validate(props[k], v, root, `${path}.${k}`));
        else if (schema.additionalProperties === false) errors.push(`${path}.${k}: not allowed`);
      }
      break;
    }
    case undefined:
      if (!('const' in schema) && !Array.isArray(schema.enum)) errors.push(`${path}: schema without type`);
      break;
    default:
      errors.push(`${path}: unsupported type ${String(schema.type)}`);
  }
  return errors;
}
