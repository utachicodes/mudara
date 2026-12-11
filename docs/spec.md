# UI specs

A UI spec is a small JSON file that describes one screen. A model fills in the
spec instead of writing markup, and Mudara renders it with its guarded
primitives. A valid spec renders to a screen that passes the audit, so the
screen cannot have a missing label, an off-scale font or a small tap target.

The format is version 1. The schema is `schema/ui-spec.schema.json`, also
exported as `mudara/ui-spec.schema.json`. The validator reads the same object
the schema file is written from, and a test fails if the file is stale.

## Screens

Every spec has `specVersion` (always `1`), `screen`, and `title` (1 to 80
characters). `description` (up to 280) is optional.

| `screen` | What it is | Required | Optional |
| --- | --- | --- | --- |
| `form` | One form with a submit button | `fields` (1 to 30), `submit` | `cancel` |
| `settings` | Grouped fields with one save button | `sections` (1 to 10), `save` | none |
| `table` | Rows and columns | `columns` (1 to 8), `rows` (up to 200) | `empty`, `actions` (up to 3) |
| `dashboard` | Stat cards and panels | at least one of `stats`, `panels` (up to 6 each) | none |

An empty `rows` list needs an `empty` message with a `title`.

### Fields

A field has `type`, `id`, and `label` (1 to 60 characters). `id` is lowercase
letters, digits and hyphens, starts with a letter, and is unique on the screen.
Optional on every field: `hint` (up to 120) and `required`.

| `type` | Extra properties |
| --- | --- |
| `text`, `email`, `password`, `number` | `placeholder`, `value` |
| `textarea` | `placeholder`, `value`, `rows` (2 to 12) |
| `select` | `options` (1 to 50, required), `value` (one of the options) |
| `checkbox` | `checked` |

Labels are required and always visible. There is no way to use a placeholder as
a label.

### Example

```json
{
  "specVersion": 1,
  "screen": "form",
  "title": "New task",
  "fields": [
    { "type": "text", "id": "name", "label": "Task name", "required": true },
    { "type": "select", "id": "owner", "label": "Owner", "options": ["Amina", "Jonas"] }
  ],
  "submit": { "label": "Create task" }
}
```

More in [examples/specs](../examples/specs): a form, a settings screen, a table
and a dashboard.

## Rules the validator enforces

- Every string is non-empty and has a length limit, so copy cannot run away.
- No em dashes in any copy.
- Unknown properties are errors, with a "did you mean" when one is close.
- Unknown `screen` and `type` values list the valid ones.
- Field ids are unique across the whole screen, option values are unique, and a
  select's `value` is one of its options.
- Table rows only use keys that are columns.

Every error has a `path`, a `message` and a `fix`. All problems are reported at
once.

## Command line

```sh
npx mudara spec validate screens/*.json
npx mudara spec audit screens/*.json --fail-on warning
```

`validate` needs no browser. `audit` validates first, then renders each valid
spec in Chrome and runs the audit on the result. Invalid specs are reported and
never rendered. Exit codes: 0 all good, 1 an invalid spec or audit issues at
`--fail-on`, 2 a usage or runtime error. `--format json` works for both.

## In code

```js
import { mount } from "mudara";
import { renderSpec, validateSpec } from "mudara/spec";

const { ok, errors } = validateSpec(spec);
mount(document.getElementById("app"), () =>
  renderSpec(spec, {
    onSubmit: (values) => save(values),
    onCancel: () => history.back(),
    onAction: (name, row) => open(row),
  }),
);
```

`renderSpec` throws a `SpecError` that lists every problem if the spec is
invalid. Call `validateSpec` first to show the errors yourself.

Forms keep their values in Mudara state. On submit, required fields that are
empty show an error and the first one takes focus. `onSubmit` runs only when
every required field is filled in.

## Asking a model for a spec

> Write a Mudara UI spec (version 1) for: <what the screen is for>. Output only
> JSON that matches schema/ui-spec.schema.json. Use plain copy with no em
> dashes. Then run `npx mudara spec validate <file>` and fix every problem it
> lists, using each `fix` line, until it passes.

The validator output is written for a model to act on, so the loop usually
converges in one or two rounds.

## Limits

- Mudara is the only renderer. React, Vue and Svelte renderers are not built;
  the spec is plain data, so they can follow.
- Four screen types. Charts, multi-step flows, custom components and layout
  control are out of scope on purpose, because each one is a way to get an
  unaudited screen.
- Table sorting, paging and search are not in the format.
- Field validation beyond `required` is not in the format.
- `spec audit` runs in Chrome at one viewport per run, like `mudara audit`.
