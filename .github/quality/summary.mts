import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing workflow input');
  return value;
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function list(value: unknown): value is unknown[] { return Array.isArray(value); }
function count(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new Error('Invalid count');
  return value;
}
function entries(value: unknown) {
  if (!list(value)) throw new Error('Missing entries');
  return value;
}
function read(value: unknown) {
  if (!record(value)) throw new Error('Missing report');
  const {schema, mode, lint, head, base, totals} = value;
  if (schema !== 1 || mode !== 'diff' || lint !== true || !record(totals) ||
      typeof head !== 'string' || typeof base !== 'string' || ![head,base].every(id => /^[0-9a-f]{40}$/.test(id)) ||
      head !== required('EXPECTED_HEAD') || base !== required('EXPECTED_BASE')) throw new Error('Wrong comparison');
  const r = {
    head, base, files: count(value['files']), checked: count(value['checked']),
    identifiers: count(value['identifiers']), typed: count(value['typed']),
    totals: {any: count(totals['any']), nonNull: count(totals['nonNull']),
      doubleAssertion: count(totals['doubleAssertion']), suppression: count(totals['suppression'])},
    supplemental: entries(value['supplemental']), deno: entries(value['deno']),
    uncovered: entries(value['uncovered']), errors: entries(value['errors']), findings: entries(value['findings']),
  };
  if (!r.files || r.typed > r.identifiers || r.checked + r.uncovered.length !== r.files)
    throw new Error('Invalid counters');
  return r;
}
const lines = ['### Type safety', '', '| Check | Result |', '| --- | --- |'];
const states = new Map([['success','PASS'],['failure','FAIL'],['skipped','NOT_RUN'],['cancelled','BLOCKED']]);
for (const [label, key] of [['Project typecheck','APP_RESULT'],['Accepted and rejected input','CONTRACT_RESULT'],['Typed lint','LINT_RESULT']] as const) {
  lines.push('| ' + label + ' | ' + (states.get(process.env[key] ?? '') ?? 'NOT_RUN') + ' |');
}
try {
  const file = join(required('RUNNER_TEMP'), 'type-safety.json');
  if (!statSync(file).isFile() || statSync(file).size > 2 * 1024 ** 2) throw new Error('Out of bounds');
  const r = read(JSON.parse(readFileSync(file, 'utf8')));
  const coverage = r.identifiers ? (r.typed / r.identifiers * 100).toFixed(2) + '%' : 'n/a';
  lines.push('', 'Head `' + r.head + '`', '', 'Base `' + r.base + '`', '', 'Project files ' + r.checked + '/' + r.files +
    ' · Identifiers without any ' + coverage, '',
    'Explicit any ' + r.totals.any + ' · Double assertions ' + r.totals.doubleAssertion +
    ' · Non-null assertions ' + r.totals.nonNull + ' · Suppressions ' + r.totals.suppression,
    '', 'Supplemental declarations ' + r.supplemental.length + ' · Separate Deno checks ' + r.deno.length,
    '', 'Files outside these TypeScript projects ' + r.uncovered.length +
    ' · Config errors ' + r.errors.length + ' · Blocking findings ' + r.findings.length);
  for (const item of [...r.errors,...r.findings].slice(0,30)) {
    if (!record(item)) throw new Error('Invalid finding');
    const detail = [item['file'], item['line'], item['rule'] ?? item['code']].join(' ').replace(/[^a-z0-9_./: -]/gi, '?');
    lines.push('- `' + detail.slice(0,240) + '`');
  }
  if (r.errors.length || r.findings.length) process.exitCode = 1;
} catch {
  lines.push('', 'The metrics artifact is missing, stale or invalid.');
  process.exitCode = 1;
}
appendFileSync(required('GITHUB_STEP_SUMMARY'), lines.join('\n') + '\n');
