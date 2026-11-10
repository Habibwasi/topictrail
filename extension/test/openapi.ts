// Validators for request bodies, built from docs/design/api/openapi.yaml (BAC-32 R-25).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { parse } from 'yaml';

// Tests run from extension/ (npm test, CI).
const specPath = resolve(process.cwd(), '../docs/design/api/openapi.yaml');
const spec = parse(readFileSync(specPath, 'utf-8')) as { components: { schemas: Record<string, unknown> } };

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
// Only the schemas, so `#/components/schemas/X` refs resolve inside this document.
ajv.addSchema({ $id: 'openapi', components: spec.components }, 'openapi');

export type SchemaName = 'UploadRequest' | 'ConsentInput' | 'UserSettingsUpdate';

/** Returns null when `body` matches the named schema, otherwise the errors. */
export function schemaErrors(name: SchemaName, body: unknown): Array<{ location: string; message: string }> | null {
  const validate = ajv.getSchema(`openapi#/components/schemas/${name}`);
  if (!validate) throw new Error(`No schema ${name}`);
  if (validate(body)) return null;
  return (validate.errors ?? []).map((e) => ({ location: `body${e.instancePath.replace(/\//g, '.')}`, message: e.message ?? 'invalid' }));
}
