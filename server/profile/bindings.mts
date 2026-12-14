interface Statement {
  bind(...values: (string | number)[]): Statement;
  first(): Promise<unknown>;
  all(): Promise<unknown>;
  run(): Promise<unknown>;
}
export interface Database {
  prepare(sql: string): Statement;
}
export interface Environment {
  PROFILE_DB: Database;
  PROFILE_ACCESS_ISSUER?: string;
  PROFILE_ACCESS_AUDIENCE?: string;
}
export function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function array(value: unknown): value is unknown[] {
  return Array.isArray(value);
}
export function rows(result: unknown) {
  if (!object(result) || ('success' in result && result['success'] !== true) || !array(result['results'])) throw new Error('Invalid rows');
  return result['results'];
}
export function changes(result: unknown) {
  if (!object(result) || ('success' in result && result['success'] !== true) || !object(result['meta'])) throw new Error('Write failed');
  const count = result['meta']['changes'];
  if (count !== 0 && count !== 1) throw new Error('Unexpected change count');
  return count;
}
export function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
