// Locate start tags in HTML source and edit inline style attributes in place.
//
// The autofixer must change a file without reformatting it, so it works on the
// text: find each start tag with its offsets, and splice only the characters
// that need to change.

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);
export const MARKER = "data-mudara-src";

/**
 * Every start tag in `source`, in order: `{ name, start, nameEnd, end, attrs }`.
 * `attrs` maps lowercase attribute names to `{ start, end, valueStart, valueEnd, quote }`
 * (value offsets are null for a bare attribute). Skips comments, doctype, CDATA,
 * processing instructions, and the text inside script, style, textarea and title.
 */
export function findStartTags(source) {
  const tags = [];
  let index = 0;
  while (index < source.length) {
    const open = source.indexOf("<", index);
    if (open === -1) break;
    if (source.startsWith("<!--", open)) {
      const close = source.indexOf("-->", open + 4);
      index = close === -1 ? source.length : close + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", open)) {
      const close = source.indexOf("]]>", open);
      index = close === -1 ? source.length : close + 3;
      continue;
    }
    if (source[open + 1] === "!" || source[open + 1] === "?" || source[open + 1] === "/") {
      const close = source.indexOf(">", open);
      index = close === -1 ? source.length : close + 1;
      continue;
    }
    const nameMatch = /^<([a-zA-Z][^\s/>]*)/.exec(source.slice(open, open + 80));
    if (!nameMatch) {
      index = open + 1;
      continue;
    }
    const name = nameMatch[1].toLowerCase();
    const nameEnd = open + nameMatch[0].length;
    const attrs = {};
    let cursor = nameEnd;
    let closed = false;
    while (cursor < source.length) {
      const rest = source.slice(cursor);
      const gap = /^[\s/]+/.exec(rest);
      if (gap) {
        cursor += gap[0].length;
        continue;
      }
      if (source[cursor] === ">") {
        closed = true;
        break;
      }
      const attr = /^([^\s"'<>/=]+)/.exec(rest);
      if (!attr) {
        cursor += 1;
        continue;
      }
      const start = cursor;
      cursor += attr[0].length;
      const after = /^\s*=\s*/.exec(source.slice(cursor));
      const key = attr[1].toLowerCase();
      if (!after) {
        attrs[key] = { start, end: cursor, valueStart: null, valueEnd: null, quote: "" };
        continue;
      }
      cursor += after[0].length;
      const quote = source[cursor] === '"' || source[cursor] === "'" ? source[cursor] : "";
      let valueStart;
      let valueEnd;
      if (quote) {
        valueStart = cursor + 1;
        valueEnd = source.indexOf(quote, valueStart);
        if (valueEnd === -1) valueEnd = source.length;
        cursor = valueEnd + 1;
      } else {
        valueStart = cursor;
        const bare = /^[^\s>]*/.exec(source.slice(cursor));
        cursor += bare[0].length;
        valueEnd = cursor;
      }
      attrs[key] = { start, end: cursor, valueStart, valueEnd, quote };
    }
    const end = closed ? cursor + 1 : source.length;
    tags.push({ name, start: open, nameEnd, end, attrs });
    index = end;
    if (RAW_TEXT.has(name)) {
      const closeTag = new RegExp(`</${name}\\s*>`, "i").exec(source.slice(index));
      index = closeTag ? index + closeTag.index + closeTag[0].length : source.length;
    }
  }
  return tags;
}

/**
 * Add a marker attribute carrying each start tag's index, so a browser can map an
 * element back to its source. Edits never add or remove tags, so an index stays valid
 * across a fix. Returns the instrumented text.
 */
export function instrument(source, tags = findStartTags(source)) {
  let out = "";
  let last = 0;
  tags.forEach((tag, index) => {
    out += `${source.slice(last, tag.nameEnd)} ${MARKER}="${index}"`;
    last = tag.nameEnd;
  });
  return out + source.slice(last);
}

/** Split a style attribute value into declarations with their offsets. */
export function parseDeclarations(value) {
  const found = [];
  let depth = 0;
  let quote = "";
  let start = 0;
  const push = (end) => {
    const text = value.slice(start, end);
    const colon = text.indexOf(":");
    if (colon > 0) {
      const property = text.slice(0, colon).trim().toLowerCase();
      const raw = text.slice(colon + 1);
      const lead = raw.length - raw.trimStart().length;
      found.push({
        property,
        start,
        end,
        value: raw.trim(),
        valueStart: start + colon + 1 + lead,
        valueEnd: start + colon + 1 + lead + raw.trim().length,
      });
    }
    start = end + 1;
  };
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === ";" && depth === 0) push(i);
  }
  push(value.length);
  return found;
}

/** Values we do not try to edit safely: templating that is not plain CSS. */
export function isTemplated(value) {
  return /\{\{|\{%|<%|\$\{|<\?|\{\s*[a-zA-Z_.]+\s*\}/.test(value);
}

/**
 * Plan the edit for the style attribute of one start tag. `changes` is a list of
 * `{ property, set }` (replace the last declaration of that property, or append one)
 * and `{ property, remove: true }`. Declarations that are not touched keep their
 * exact text. Returns `{ edits: [{ start, end, text }] }` in source offsets, or
 * `{ reason }` when the tag cannot be edited safely.
 */
export function planStyleEdits(source, tag, changes) {
  const attr = tag.attrs.style;
  if (!attr) return { reason: "the style comes from a stylesheet, not an inline style attribute" };
  if (attr.valueStart === null || !attr.quote) return { reason: "the style attribute is not quoted" };
  const value = source.slice(attr.valueStart, attr.valueEnd);
  if (isTemplated(value)) return { reason: "the style attribute contains template syntax" };

  const declarations = parseDeclarations(value).map((d) => ({
    property: d.property,
    name: value.slice(d.start, d.start + value.slice(d.start, d.end).indexOf(":")).trim(),
    value: d.value,
    text: value.slice(d.start, d.end).trim(),
  }));
  for (const change of changes) {
    if (change.remove) {
      for (let i = declarations.length - 1; i >= 0; i -= 1) {
        if (declarations[i].property === change.property) declarations.splice(i, 1);
      }
      continue;
    }
    const index = declarations.map((d) => d.property).lastIndexOf(change.property);
    if (index === -1) {
      declarations.push({ property: change.property, text: `${change.property}: ${change.set}` });
    } else {
      const important = /!important\s*$/i.test(declarations[index].value) ? " !important" : "";
      declarations[index].text = `${declarations[index].name}: ${change.set}${important}`;
    }
  }

  if (declarations.length === 0) {
    let start = attr.start;
    while (start > 0 && /\s/.test(source[start - 1])) start -= 1;
    return { edits: [{ start, end: attr.end, text: "" }] };
  }
  const trailing = value.trimEnd().endsWith(";") ? ";" : "";
  const text = declarations.map((d) => d.text).join("; ") + trailing;
  return { edits: text === value ? [] : [{ start: attr.valueStart, end: attr.valueEnd, text }] };
}

/** Apply non-overlapping edits. Throws if two edits overlap. */
export function applyEdits(source, edits) {
  const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < ordered.length; i += 1) {
    if (ordered[i].start < ordered[i - 1].end) throw new Error("overlapping edits");
  }
  let out = "";
  let last = 0;
  for (const edit of ordered) {
    out += source.slice(last, edit.start) + edit.text;
    last = edit.end;
  }
  return out + source.slice(last);
}
