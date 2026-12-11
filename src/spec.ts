// A constrained UI spec: a small JSON description of a screen (form, settings,
// table or dashboard) that a model fills in instead of writing markup. The
// schema is the single source of truth. `validateSpec` interprets it,
// `SPEC_SCHEMA` is written to schema/ui-spec.schema.json from the same object,
// and `renderSpec` builds the screen from Mudara's guarded primitives, so a
// valid spec renders to something that already passes the audit.

import { h, type Child } from "./dom.js";
import { state } from "./reactivity.js";
import {
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  Field,
  Heading,
  Select,
  Stack,
  Text,
  TextInput,
  Textarea,
} from "./ui.js";

export const SPEC_VERSION = 1;

// ---- Schema ---------------------------------------------------------------

export type JsonSchema = {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: JsonSchema;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean | JsonSchema;
  oneOf?: JsonSchema[];
  description?: string;
  title?: string;
  $schema?: string;
  $id?: string;
  /** Extension: the property that discriminates the `oneOf` variants. */
  "x-discriminator"?: string;
  /** Extension: items of this array must have distinct values for this property. */
  "x-unique"?: string;
};

const NO_EM_DASH = "^[^—]*$";

const copy = (max: number, description?: string): JsonSchema => ({
  type: "string",
  minLength: 1,
  maxLength: max,
  pattern: NO_EM_DASH,
  ...(description ? { description } : {}),
});

const id: JsonSchema = {
  type: "string",
  pattern: "^[a-z][a-z0-9-]{0,39}$",
  description: "Lowercase letters, digits and hyphens, starting with a letter. Unique per screen.",
};

const object = (
  properties: Record<string, JsonSchema>,
  required: string[],
  description?: string,
): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
  ...(description ? { description } : {}),
});

const stringList = (max: number, item: JsonSchema): JsonSchema => ({
  type: "array",
  minItems: 1,
  maxItems: max,
  items: item,
});

const fieldCommon = {
  id,
  label: copy(60),
  hint: copy(120),
  required: { type: "boolean" } as JsonSchema,
};

const FIELD: JsonSchema = {
  oneOf: [
    ...(["text", "email", "password", "number"] as const).map((type) =>
      object(
        {
          type: { const: type },
          ...fieldCommon,
          placeholder: copy(60),
          value: { type: "string", maxLength: 200, pattern: NO_EM_DASH },
        },
        ["type", "id", "label"],
      ),
    ),
    object(
      {
        type: { const: "textarea" },
        ...fieldCommon,
        placeholder: copy(60),
        value: { type: "string", maxLength: 2000, pattern: NO_EM_DASH },
        rows: { type: "integer", minimum: 2, maximum: 12 },
      },
      ["type", "id", "label"],
    ),
    object(
      {
        type: { const: "select" },
        ...fieldCommon,
        value: { type: "string", maxLength: 80 },
        options: stringList(50, copy(60)),
      },
      ["type", "id", "label", "options"],
    ),
    object(
      {
        type: { const: "checkbox" },
        ...fieldCommon,
        checked: { type: "boolean" },
      },
      ["type", "id", "label"],
    ),
  ],
  "x-discriminator": "type",
};

const BUTTON = object(
  { label: copy(30), variant: { enum: ["primary", "secondary", "ghost", "danger"] } },
  ["label"],
);

const base = {
  specVersion: { const: SPEC_VERSION } as JsonSchema,
  title: copy(80),
  description: copy(280),
};

const fieldList = (max: number): JsonSchema => ({
  type: "array",
  minItems: 1,
  maxItems: max,
  items: FIELD,
  "x-unique": "id",
});

const screens: JsonSchema[] = [
  object(
    {
      ...base,
      screen: { const: "form" },
      fields: fieldList(30),
      submit: BUTTON,
      cancel: object({ label: copy(30) }, ["label"]),
    },
    ["specVersion", "screen", "title", "fields", "submit"],
    "A single form with one submit button.",
  ),
  object(
    {
      ...base,
      screen: { const: "settings" },
      sections: {
        type: "array",
        minItems: 1,
        maxItems: 10,
        items: object(
          { title: copy(60), description: copy(200), fields: fieldList(20) },
          ["title", "fields"],
        ),
      },
      save: BUTTON,
    },
    ["specVersion", "screen", "title", "sections", "save"],
    "Grouped settings with one save button.",
  ),
  object(
    {
      ...base,
      screen: { const: "table" },
      columns: {
        type: "array",
        minItems: 1,
        maxItems: 8,
        items: object(
          { key: id, label: copy(40), align: { enum: ["start", "end"] } },
          ["key", "label"],
        ),
        "x-unique": "key",
      },
      rows: {
        type: "array",
        maxItems: 200,
        items: {
          type: "object",
          additionalProperties: { type: ["string", "number"], maxLength: 120 },
        },
      },
      empty: object({ title: copy(60), description: copy(200) }, ["title"]),
      actions: {
        type: "array",
        minItems: 1,
        maxItems: 3,
        items: BUTTON,
      },
    },
    ["specVersion", "screen", "title", "columns", "rows"],
    "A table of rows. An empty table needs an `empty` message.",
  ),
  object(
    {
      ...base,
      screen: { const: "dashboard" },
      stats: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: object(
          {
            label: copy(40),
            value: copy(20),
            hint: copy(60),
            tone: { enum: ["neutral", "success", "warning", "danger"] },
          },
          ["label", "value"],
        ),
      },
      panels: {
        type: "array",
        minItems: 1,
        maxItems: 6,
        items: object(
          {
            title: copy(60),
            text: copy(280),
            items: {
              type: "array",
              minItems: 1,
              maxItems: 10,
              items: object({ label: copy(40), value: copy(20) }, ["label", "value"]),
            },
          },
          ["title"],
        ),
      },
    },
    ["specVersion", "screen", "title"],
    "Stat cards and panels. Needs at least one of `stats` or `panels`.",
  ),
];

export const SPEC_SCHEMA: JsonSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: "https://mudara.utachi.website/schema/ui-spec.schema.json",
  title: "Mudara UI spec",
  description: `Version ${SPEC_VERSION} of the constrained screen format. A valid spec renders to a screen that passes the Mudara audit.`,
  oneOf: screens,
  "x-discriminator": "screen",
};

// ---- Validation -----------------------------------------------------------

export interface SpecIssue {
  /** Where the problem is, such as `fields[2].label`. */
  path: string;
  message: string;
  /** What to change. */
  fix: string;
}

export interface SpecResult {
  ok: boolean;
  errors: SpecIssue[];
}

const join = (path: string, key: string | number): string =>
  typeof key === "number" ? `${path}[${key}]` : path === "$" ? key : `${path}.${key}`;

const kind = (value: unknown): string =>
  value === null ? "null" : Array.isArray(value) ? "an array" : typeof value === "object" ? "an object" : `a ${typeof value}`;

const quote = (value: unknown): string => JSON.stringify(value);

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = next;
    }
  }
  return row[b.length]!;
}

function closest(value: string, options: string[]): string | undefined {
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const option of options) {
    const d = distance(value.toLowerCase(), option.toLowerCase());
    if (d < bestDistance) {
      best = option;
      bestDistance = d;
    }
  }
  return best !== undefined && bestDistance <= Math.max(2, Math.floor(best.length / 3))
    ? best
    : undefined;
}

function actualType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number" && Number.isInteger(value)) return "integer";
  return typeof value;
}

function fitsType(value: unknown, type: string): boolean {
  const actual = actualType(value);
  return actual === type || (type === "number" && actual === "integer");
}

function check(value: unknown, schema: JsonSchema, path: string, errors: SpecIssue[]): void {
  if (schema.oneOf) {
    const key = schema["x-discriminator"];
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      errors.push({
        path,
        message: `Expected an object, got ${kind(value)}.`,
        fix: "Replace it with an object.",
      });
      return;
    }
    const tag = (value as Record<string, unknown>)[key ?? ""];
    const variants = schema.oneOf.filter(
      (variant) => variant.properties?.[key ?? ""]?.const === tag,
    );
    if (variants.length === 0) {
      const valid = [
        ...new Set(schema.oneOf.map((variant) => variant.properties?.[key ?? ""]?.const as string)),
      ];
      const where = join(path, key ?? "");
      const guess = typeof tag === "string" ? closest(tag, valid) : undefined;
      errors.push({
        path: tag === undefined ? path : where,
        message:
          tag === undefined
            ? `Missing "${key}".`
            : `${quote(tag)} is not a known ${key}.`,
        fix: guess
          ? `Did you mean ${quote(guess)}? Valid values: ${valid.map(quote).join(", ")}.`
          : `Set "${key}" to one of ${valid.map(quote).join(", ")}.`,
      });
      return;
    }
    check(value, variants[0]!, path, errors);
    return;
  }

  if ("const" in schema && value !== schema.const) {
    errors.push({
      path,
      message: `Expected ${quote(schema.const)}, got ${quote(value)}.`,
      fix: `Set it to ${quote(schema.const)}.`,
    });
    return;
  }

  if (schema.enum && !schema.enum.includes(value)) {
    const valid = schema.enum.map(quote).join(", ");
    const guess = typeof value === "string" ? closest(value, schema.enum as string[]) : undefined;
    errors.push({
      path,
      message: `${quote(value)} is not an allowed value.`,
      fix: guess ? `Did you mean ${quote(guess)}? Allowed: ${valid}.` : `Use one of ${valid}.`,
    });
    return;
  }

  if (schema.type) {
    const types = ([] as string[]).concat(schema.type);
    if (!types.some((type) => fitsType(value, type))) {
      errors.push({
        path,
        message: `Expected ${types.join(" or ")}, got ${kind(value)}.`,
        fix: `Change it to ${types.join(" or ")}.`,
      });
      return;
    }
  }

  if (typeof value === "string") {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push({
        path,
        message: "It is empty.",
        fix: "Write the text a person should read here.",
      });
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      errors.push({
        path,
        message: `It is ${value.length} characters, over the limit of ${schema.maxLength}.`,
        fix: `Shorten it to ${schema.maxLength} characters or fewer.`,
      });
    }
    if (schema.pattern === NO_EM_DASH) {
      if (value.includes("—")) {
        errors.push({
          path,
          message: "It contains an em dash.",
          fix: "Use a comma, a colon, a period or a hyphen instead.",
        });
      }
    } else if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push({
        path,
        message: `${quote(value)} does not match the required format.`,
        fix: schema.description ?? `It must match ${schema.pattern}.`,
      });
    }
  }

  if (typeof value === "number") {
    if (schema.minimum !== undefined && value < schema.minimum) {
      errors.push({ path, message: `${value} is below ${schema.minimum}.`, fix: `Use ${schema.minimum} or more.` });
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      errors.push({ path, message: `${value} is above ${schema.maximum}.`, fix: `Use ${schema.maximum} or less.` });
    }
  }

  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push({
        path,
        message: `It has ${value.length} items, but needs at least ${schema.minItems}.`,
        fix: `Add ${schema.minItems - value.length} more, or remove the property if it is optional.`,
      });
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push({
        path,
        message: `It has ${value.length} items, over the limit of ${schema.maxItems}.`,
        fix: `Keep ${schema.maxItems} or fewer. Split the screen if it needs more.`,
      });
    }
    if (schema.items) {
      value.forEach((item, index) => check(item, schema.items!, join(path, index), errors));
    }
    const unique = schema["x-unique"];
    if (unique) {
      const seen = new Map<unknown, number>();
      value.forEach((item, index) => {
        const key = (item as Record<string, unknown> | null)?.[unique];
        if (key === undefined) return;
        if (seen.has(key)) {
          errors.push({
            path: join(join(path, index), unique),
            message: `${quote(key)} is already used by item ${seen.get(key)}.`,
            fix: `Give each item its own ${unique}.`,
          });
        } else seen.set(key, index);
      });
    }
  }

  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const known = Object.keys(schema.properties ?? {});
    for (const key of schema.required ?? []) {
      if (!(key in record)) {
        errors.push({
          path: join(path, key),
          message: `Missing required property "${key}".`,
          fix: `Add "${key}".`,
        });
      }
    }
    for (const [key, child] of Object.entries(record)) {
      const childSchema = schema.properties?.[key];
      if (childSchema) {
        check(child, childSchema, join(path, key), errors);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
        check(child, schema.additionalProperties, join(path, key), errors);
      } else if (schema.additionalProperties === false) {
        const guess = closest(key, known);
        errors.push({
          path: join(path, key),
          message: `"${key}" is not part of this spec.`,
          fix: guess
            ? `Did you mean "${guess}"? Otherwise remove it.`
            : `Remove it. Allowed here: ${known.join(", ")}.`,
        });
      }
    }
  }
}

type Spec = Record<string, unknown>;

function semantic(spec: Spec, errors: SpecIssue[]): void {
  const checkFields = (list: unknown, path: string) => {
    if (!Array.isArray(list)) return;
    list.forEach((raw, index) => {
      const field = raw as Spec;
      if (field?.type === "select" && typeof field.value === "string" && Array.isArray(field.options)) {
        if (!field.options.includes(field.value)) {
          errors.push({
            path: join(join(path, index), "value"),
            message: `${quote(field.value)} is not one of the options.`,
            fix: `Use one of ${(field.options as unknown[]).map(quote).join(", ")}, or remove "value".`,
          });
        }
      }
      if (field?.type === "select" && Array.isArray(field.options)) {
        const options = field.options as unknown[];
        options.forEach((option, optionIndex) => {
          if (options.indexOf(option) !== optionIndex) {
            errors.push({
              path: join(join(join(path, index), "options"), optionIndex),
              message: `${quote(option)} appears twice.`,
              fix: "Remove the repeat.",
            });
          }
        });
      }
    });
  };

  if (spec.screen === "form") checkFields(spec.fields, "fields");

  if (spec.screen === "settings" && Array.isArray(spec.sections)) {
    const seen = new Map<unknown, string>();
    (spec.sections as Spec[]).forEach((section, sectionIndex) => {
      const base = join(join("sections", sectionIndex), "fields");
      checkFields(section?.fields, base);
      if (Array.isArray(section?.fields)) {
        (section.fields as Spec[]).forEach((field, index) => {
          const where = join(join(base, index), "id");
          if (field?.id !== undefined && seen.has(field.id)) {
            errors.push({
              path: where,
              message: `${quote(field.id)} is already used at ${seen.get(field.id)}.`,
              fix: "Give each field its own id across the whole screen.",
            });
          } else if (field?.id !== undefined) seen.set(field.id, where);
        });
      }
    });
  }

  if (spec.screen === "table" && Array.isArray(spec.columns) && Array.isArray(spec.rows)) {
    const keys = (spec.columns as Spec[]).map((column) => column?.key as string);
    (spec.rows as Spec[]).forEach((row, index) => {
      for (const key of Object.keys(row ?? {})) {
        if (!keys.includes(key)) {
          const guess = closest(key, keys);
          errors.push({
            path: join(join("rows", index), key),
            message: `"${key}" is not one of the columns.`,
            fix: guess ? `Did you mean "${guess}"? Otherwise remove it.` : `Use one of ${keys.map(quote).join(", ")}.`,
          });
        }
      }
    });
    if (spec.rows.length === 0 && !spec.empty) {
      errors.push({
        path: "empty",
        message: "A table with no rows needs an empty message.",
        fix: 'Add "empty": { "title": "No orders yet" }, or add rows.',
      });
    }
  }

  if (spec.screen === "dashboard" && !spec.stats && !spec.panels) {
    errors.push({
      path: "$",
      message: "A dashboard needs at least one of `stats` or `panels`.",
      fix: 'Add "stats" with a label and a value, or "panels" with a title.',
    });
  }
}

export function validateSpec(spec: unknown): SpecResult {
  const errors: SpecIssue[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return {
      ok: false,
      errors: [
        { path: "$", message: `A spec must be an object, got ${kind(spec)}.`, fix: "Start with { \"specVersion\": 1, \"screen\": \"form\", ... }." },
      ],
    };
  }
  const version = (spec as Spec).specVersion;
  if (version !== undefined && version !== SPEC_VERSION) {
    return {
      ok: false,
      errors: [
        {
          path: "specVersion",
          message: `This is spec version ${String(version)}. This build reads version ${SPEC_VERSION}.`,
          fix: `Set "specVersion" to ${SPEC_VERSION}, or upgrade mudara.`,
        },
      ],
    };
  }
  check(spec, SPEC_SCHEMA, "$", errors);
  if (errors.length === 0) semantic(spec as Spec, errors);
  return { ok: errors.length === 0, errors };
}

export class SpecError extends Error {
  readonly errors: SpecIssue[];
  constructor(errors: SpecIssue[]) {
    super(
      `Invalid UI spec:\n${errors.map((e) => `  ${e.path}: ${e.message} ${e.fix}`).join("\n")}`,
    );
    this.name = "SpecError";
    this.errors = errors;
  }
}

export function formatSpecErrors(errors: SpecIssue[]): string {
  return errors.map((e) => `${e.path}: ${e.message}\n    fix: ${e.fix}`).join("\n");
}

// ---- Rendering --------------------------------------------------------------

export interface RenderSpecOptions {
  onSubmit?: (values: Record<string, string | boolean>) => void;
  onCancel?: () => void;
  onAction?: (action: string, row: Record<string, string | number>) => void;
}

type FieldSpec = {
  type: "text" | "email" | "password" | "number" | "textarea" | "select" | "checkbox";
  id: string;
  label: string;
  hint?: string;
  required?: boolean;
  placeholder?: string;
  value?: string;
  checked?: boolean;
  rows?: number;
  options?: string[];
};

type ButtonSpec = { label: string; variant?: "primary" | "secondary" | "ghost" | "danger" };

function renderFields(
  fields: FieldSpec[],
  values: Record<string, string | boolean>,
  errors: Record<string, string>,
): Child[] {
  return fields.map((field) => {
    const fieldError = () => errors[field.id];
    if (field.type === "checkbox") {
      return Checkbox({
        id: field.id,
        label: field.label,
        checked: () => values[field.id] === true,
        onChange: (event: Event) => {
          values[field.id] = (event.target as HTMLInputElement).checked;
        },
      });
    }
    const common = {
      id: field.id,
      name: field.id,
      required: field.required,
      invalid: () => Boolean(errors[field.id]),
    };
    let control: Node;
    if (field.type === "select") {
      control = Select({
        ...common,
        options: field.options,
        placeholder: field.value === undefined ? "Choose one" : undefined,
        value: () => values[field.id] ?? "",
        onChange: (event: Event) => {
          values[field.id] = (event.target as HTMLSelectElement).value;
        },
      });
    } else if (field.type === "textarea") {
      control = Textarea({
        ...common,
        rows: field.rows,
        placeholder: field.placeholder,
        value: () => values[field.id] ?? "",
        onInput: (event: Event) => {
          values[field.id] = (event.target as HTMLTextAreaElement).value;
        },
      });
    } else {
      control = TextInput({
        ...common,
        type: field.type,
        placeholder: field.placeholder,
        value: () => values[field.id] ?? "",
        onInput: (event: Event) => {
          values[field.id] = (event.target as HTMLInputElement).value;
        },
      });
    }
    return Field(
      { label: field.label, htmlFor: field.id, hint: field.hint, required: field.required, error: fieldError },
      control,
    );
  });
}

function initialValues(fields: FieldSpec[]): Record<string, string | boolean> {
  const values: Record<string, string | boolean> = {};
  for (const field of fields) {
    values[field.id] = field.type === "checkbox" ? field.checked === true : (field.value ?? "");
  }
  return values;
}

function submitHandler(
  fields: FieldSpec[],
  values: Record<string, string | boolean>,
  errors: Record<string, string>,
  options: RenderSpecOptions,
) {
  return (event: Event) => {
    event.preventDefault();
    let first: string | undefined;
    for (const field of fields) {
      const value = values[field.id];
      const missing = field.required && (field.type === "checkbox" ? value !== true : String(value ?? "").trim() === "");
      errors[field.id] = missing ? `Enter ${field.label.toLowerCase()}.` : "";
      if (missing && !first) first = field.id;
    }
    if (first) {
      const target = (event.target as HTMLElement).querySelector<HTMLElement>(`#${first}`);
      target?.focus();
      return;
    }
    options.onSubmit?.({ ...values });
  };
}

function actionRow(buttons: Child[]): Node {
  return h("div", { class: "md-actions" }, ...buttons);
}

function renderForm(spec: Spec, options: RenderSpecOptions): Node {
  const fields = spec.fields as FieldSpec[];
  const submit = spec.submit as ButtonSpec;
  const cancel = spec.cancel as { label: string } | undefined;
  const values = state(initialValues(fields));
  const errors = state(Object.fromEntries(fields.map((f) => [f.id, ""])) as Record<string, string>);
  return h(
    "form",
    { class: "md-screen", novalidate: true, onSubmit: submitHandler(fields, values, errors, options) },
    Stack({ gap: "5" }, [
      header(spec),
      ...renderFields(fields, values, errors),
      actionRow([
        Button({ type: "submit", variant: submit.variant ?? "primary" }, submit.label),
        cancel ? Button({ variant: "ghost", onClick: () => options.onCancel?.() }, cancel.label) : null,
      ]),
    ]),
  );
}

function header(spec: Spec): Node {
  return Stack({ gap: "2" }, [
    Heading({ level: 1 }, spec.title as string),
    spec.description ? Text({ muted: true }, spec.description as string) : null,
  ]);
}

function renderSettings(spec: Spec, options: RenderSpecOptions): Node {
  const sections = spec.sections as Array<{ title: string; description?: string; fields: FieldSpec[] }>;
  const all = sections.flatMap((section) => section.fields);
  const save = spec.save as ButtonSpec;
  const values = state(initialValues(all));
  const errors = state(Object.fromEntries(all.map((f) => [f.id, ""])) as Record<string, string>);
  return h(
    "form",
    { class: "md-screen", novalidate: true, onSubmit: submitHandler(all, values, errors, options) },
    Stack({ gap: "5" }, [
      header(spec),
      ...sections.map((section) =>
        Card({}, [
          Stack({ gap: "4" }, [
            Stack({ gap: "1" }, [
              Heading({ level: 2 }, section.title),
              section.description ? Text({ muted: true, size: "sm" }, section.description) : null,
            ]),
            ...renderFields(section.fields, values, errors),
          ]),
        ]),
      ),
      actionRow([Button({ type: "submit", variant: save.variant ?? "primary" }, save.label)]),
    ]),
  );
}

function renderTable(spec: Spec, options: RenderSpecOptions): Node {
  const columns = spec.columns as Array<{ key: string; label: string; align?: "start" | "end" }>;
  const rows = spec.rows as Array<Record<string, string | number>>;
  const actions = (spec.actions as ButtonSpec[] | undefined) ?? [];
  const empty = spec.empty as { title: string; description?: string } | undefined;
  const cellClass = (align?: string) => (align === "end" ? "md-table__cell--end" : undefined);
  const body =
    rows.length === 0
      ? EmptyState({ title: empty!.title, description: empty!.description })
      : h(
          "div",
          { class: "md-table-wrap", role: "region", "aria-label": spec.title as string, tabindex: "0" },
          h(
            "table",
            { class: "md-table" },
            h(
              "thead",
              null,
              h(
                "tr",
                null,
                ...columns.map((column) =>
                  h("th", { scope: "col", class: cellClass(column.align) }, column.label),
                ),
                actions.length ? h("th", { scope: "col" }, "Actions") : null,
              ),
            ),
            h(
              "tbody",
              null,
              ...rows.map((row) =>
                h(
                  "tr",
                  null,
                  ...columns.map((column) =>
                    h("td", { class: cellClass(column.align) }, String(row[column.key] ?? "")),
                  ),
                  actions.length
                    ? h(
                        "td",
                        null,
                        h(
                          "div",
                          { class: "md-actions" },
                          ...actions.map((action) =>
                            Button(
                              {
                                size: "sm",
                                variant: action.variant ?? "secondary",
                                "aria-label": `${action.label} ${String(row[columns[0]!.key] ?? "")}`.trim(),
                                onClick: () => options.onAction?.(action.label, row),
                              },
                              action.label,
                            ),
                          ),
                        ),
                      )
                    : null,
                ),
              ),
            ),
          ),
        );
  return h("main", { class: "md-screen" }, Stack({ gap: "5" }, [header(spec), body]));
}

function renderDashboard(spec: Spec): Node {
  const stats = (spec.stats as Array<{ label: string; value: string; hint?: string; tone?: "neutral" | "success" | "warning" | "danger" }> | undefined) ?? [];
  const panels = (spec.panels as Array<{ title: string; text?: string; items?: Array<{ label: string; value: string }> }> | undefined) ?? [];
  return h(
    "main",
    { class: "md-screen" },
    Stack({ gap: "5" }, [
      header(spec),
      stats.length
        ? h(
            "div",
            { class: "md-grid" },
            ...stats.map((stat) =>
              Card({ class: "md-stat" }, [
                h("p", { class: "md-stat__label" }, stat.label),
                h("p", { class: "md-stat__value" }, stat.value),
                stat.hint ? Badge({ tone: stat.tone ?? "neutral" }, stat.hint) : null,
              ]),
            ),
          )
        : null,
      panels.length
        ? h(
            "div",
            { class: "md-grid" },
            ...panels.map((panel) =>
              Card({}, [
                Stack({ gap: "3" }, [
                  Heading({ level: 2 }, panel.title),
                  panel.text ? Text({ muted: true, size: "sm" }, panel.text) : null,
                  panel.items
                    ? h(
                        "ul",
                        { class: "md-list" },
                        ...panel.items.map((item) =>
                          h("li", null, h("span", null, item.label), h("strong", null, item.value)),
                        ),
                      )
                    : null,
                ]),
              ]),
            ),
          )
        : null,
    ]),
  );
}

/** Build the screen a spec describes. Throws a `SpecError` listing every problem if the spec is invalid. */
export function renderSpec(spec: unknown, options: RenderSpecOptions = {}): Node {
  const result = validateSpec(spec);
  if (!result.ok) throw new SpecError(result.errors);
  const value = spec as Spec;
  switch (value.screen) {
    case "form":
      return renderForm(value, options);
    case "settings":
      return renderSettings(value, options);
    case "table":
      return renderTable(value, options);
    default:
      return renderDashboard(value);
  }
}
