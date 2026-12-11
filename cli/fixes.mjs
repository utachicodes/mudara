// Decide which audit issues have a safe, deterministic fix in the HTML source.
//
// A fix is safe when it edits a plain inline style attribute and has exactly
// one correct answer. Everything else is reported as a hint with the reason it
// was not applied. Nothing here guesses.

import { FONT_SIZE_TOKENS, MIN_SELECT_RIGHT_PADDING_PX, TYPE_SCALE_PX } from "../dist/audit.js";
import { applyEdits, planStyleEdits } from "./source.mjs";

const TOUCH_TARGET_FIX_PX = 44;

const HINT_REASONS = {
  "no-em-dash": "which punctuation replaces the dash changes the copy, so a person should choose",
  "img-alt": "alt text has to describe the image, or be empty if it is decorative",
  "control-label": "the label text has to come from a person",
  "control-name": "the accessible name has to come from a person",
  "heading-order": "retagging a heading changes the document outline",
  "duplicate-id": "other markup or scripts may refer to the id",
  "text-contrast": "colors are a design decision",
  "font-family-off-scale": "changing the font changes the design",
  "layout-overflow": "fixing a layout bug needs layout judgment",
  "text-clipped": "fixing clipped text needs layout judgment",
  "layout-overlap": "fixing an overlap needs layout judgment",
  "select-text-collision": "fixing the collision needs layout judgment",
};

/** The scale steps nearest to `size`: one entry, or two when the size is exactly between steps. */
function nearestSteps(size, scale = TYPE_SCALE_PX) {
  let best = [];
  let bestDistance = Infinity;
  for (const step of scale) {
    const distance = Math.abs(step - size);
    if (distance < bestDistance - 1e-9) {
      best = [step];
      bestDistance = distance;
    } else if (Math.abs(distance - bestDistance) < 1e-9) {
      best.push(step);
    }
  }
  return best;
}

function px(text) {
  const match = /^(-?\d*\.?\d+)px$/.exec(String(text ?? "").trim());
  return match ? Number(match[1]) : null;
}

function inlineValue(source, tag, property) {
  const attr = tag.attrs.style;
  if (!attr || attr.valueStart === null) return undefined;
  const value = source.slice(attr.valueStart, attr.valueEnd);
  const pattern = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]*)`, "gi");
  let found;
  for (const match of value.matchAll(pattern)) found = match[1].trim();
  return found;
}

/** One issue's proposal: `{ changes }` for the style attribute, or `{ hint }`. */
function propose(issue, source, tag, config = {}) {
  switch (issue.code) {
    case "font-size-off-scale": {
      const size = px(issue.observed);
      if (size === null) return { hint: "the size is not a plain px value" };
      const teamScale = config.typeScale?.length ? config.typeScale : null;
      const steps = nearestSteps(size, teamScale ?? TYPE_SCALE_PX);
      if (steps.length > 1) {
        return { hint: `${size}px is exactly between ${steps[0]}px and ${steps[1]}px, so a person should pick one` };
      }
      const step = steps[0];
      // Mudara's tokens only describe Mudara's own scale; a team scale gets plain px.
      const token = teamScale ? undefined : FONT_SIZE_TOKENS[step];
      const set = token ? `var(${token}, ${step}px)` : `${step}px`;
      return { changes: [{ property: "font-size", set }], summary: `font-size ${size}px to ${set}` };
    }
    case "select-chevron-space": {
      if (inlineValue(source, tag, "padding-right") === undefined && inlineValue(source, tag, "padding") === undefined) {
        return { hint: "the padding comes from a stylesheet, not an inline style" };
      }
      const set = `${MIN_SELECT_RIGHT_PADDING_PX}px`;
      return { changes: [{ property: "padding-right", set }], summary: `padding-right to ${set}` };
    }
    case "focus-outline-removed": {
      if (inlineValue(source, tag, "outline") === undefined) {
        return { hint: "the outline is removed in a stylesheet, not an inline style" };
      }
      return { changes: [{ property: "outline", remove: true }], summary: "remove the outline declaration" };
    }
    case "touch-target-size": {
      const height = inlineValue(source, tag, "height");
      if (height === undefined || px(height) === null) {
        return { hint: "the height does not come from a plain inline px height" };
      }
      const set = `${Math.max(TOUCH_TARGET_FIX_PX, config.minTargetHeight ?? 0)}px`;
      return {
        changes: [{ property: "height", remove: true }, { property: "min-height", set }],
        summary: `height ${height} to min-height ${set}`,
      };
    }
    default:
      return { hint: HINT_REASONS[issue.code] ?? "there is no single correct automatic fix" };
  }
}

/**
 * Plan fixes for the issues found in one HTML file.
 *
 * @param source  the file's text
 * @param tags    `findStartTags(source)`
 * @param issues  `[{ issue, src }]`, where `src` is the start tag's index or null when the
 *                element is not in the source (built at runtime, or implied by the parser)
 * @returns `{ fixes, hints, edits }`. Each fix covers one start tag and may resolve several issues.
 */
export function planFixes(source, tags, issues, config = {}) {
  const byTag = new Map();
  const hints = [];
  const hint = (entry, reason) =>
    hints.push({ code: entry.issue.code, selector: entry.issue.selector, reason, suggestion: entry.issue.fix });

  for (const entry of issues) {
    if (entry.src === null || entry.src === undefined) {
      hint(entry, "the element is created at runtime or implied by the parser, so it is not in the HTML source");
      continue;
    }
    const tag = tags[entry.src];
    const proposal = propose(entry.issue, source, tag, config);
    if (proposal.hint) {
      hint(entry, proposal.hint);
      continue;
    }
    if (!byTag.has(entry.src)) byTag.set(entry.src, []);
    byTag.get(entry.src).push({ entry, proposal });
  }

  const fixes = [];
  const edits = [];
  for (const [index, group] of byTag) {
    const tag = tags[index];
    const changes = group.flatMap(({ proposal }) => proposal.changes);
    const plan = planStyleEdits(source, tag, changes);
    if (plan.reason) {
      for (const { entry } of group) hint(entry, plan.reason);
      continue;
    }
    if (plan.edits.length === 0) continue;
    const before = source.slice(tag.start, tag.end);
    const after = applyEdits(source.slice(tag.start, tag.end), plan.edits.map((e) => ({ ...e, start: e.start - tag.start, end: e.end - tag.start })));
    fixes.push({
      index,
      codes: [...new Set(group.map(({ entry }) => entry.issue.code))].sort(),
      selector: group[0].entry.issue.selector,
      description: group.map(({ proposal }) => proposal.summary).join("; "),
      before,
      after,
    });
    edits.push(...plan.edits);
  }
  return { fixes, hints, edits };
}
