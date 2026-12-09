import { Prisma } from "@prisma/client";

const SERVER_MANAGED = new Set(["id", "createdAt", "updatedAt"]);
const cache = new Map<string, Set<string>>();

/**
 * Fields of a Prisma model that client data may set: scalars, enums and
 * embedded (composite) types. Leaves out ids, timestamps, relations and
 * foreign keys. Read from the generated schema, so new fields are picked up.
 */
export function writableFields(model: string): Set<string> {
  const cached = cache.get(model);
  if (cached) return cached;

  const def = Prisma.dmmf.datamodel.models.find((m) => m.name === model);
  if (!def) throw new Error(`Unknown model: ${model}`);

  const foreignKeys = new Set(
    def.fields.flatMap((f) => f.relationFromFields ?? []),
  );
  const fields = new Set(
    def.fields
      .filter(
        (f) =>
          !f.relationName &&
          !f.isUpdatedAt &&
          !SERVER_MANAGED.has(f.name) &&
          !foreignKeys.has(f.name),
      )
      .map((f) => f.name),
  );
  cache.set(model, fields);
  return fields;
}

/** Copy only the writable fields of `model` from `value`; anything else is dropped. */
export function pickWritable(
  model: string,
  value: unknown,
): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const allowed = writableFields(model);
  return Object.fromEntries(
    Object.entries(value).filter(
      ([key, v]) => allowed.has(key) && v !== undefined,
    ),
  );
}
