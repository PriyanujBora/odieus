/**
 * Tiny argument validation for tool calls. Replaces zod, which added more to
 * the bundle than the rest of the side panel combined. Errors read like
 * instructions, because the model reads them and retries.
 */

export class ArgError extends Error {}

type Obj = Record<string, unknown>;

export function asObject(v: unknown): Obj {
  if (v && typeof v === 'object' && !Array.isArray(v)) return v as Obj;
  throw new ArgError('arguments must be a JSON object');
}

export function optString(o: Obj, key: string, max: number): string | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new ArgError(`${key} must be a string`);
  if (v.length > max) throw new ArgError(`${key} must be at most ${max} characters`);
  return v;
}

export function optInt(o: Obj, key: string, min: number, max: number): number | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; // models sometimes quote numbers
  if (typeof n !== 'number' || !Number.isInteger(n)) throw new ArgError(`${key} must be a whole number`);
  return Math.min(max, Math.max(min, n)); // clamp rather than fail: a near-miss is still useful
}

export function optStringArray(o: Obj, key: string, maxItems: number, maxLen: number): string[] | undefined {
  const v = o[key];
  if (v === undefined || v === null) return undefined;
  const list = typeof v === 'string' ? [v] : v; // tolerate a single string
  if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) throw new ArgError(`${key} must be a list of strings`);
  return list.slice(0, maxItems).map((s) => s.slice(0, maxLen));
}
