export type AuditSeverity = "error" | "warning";

/** Where an element rendered, in CSS pixels relative to the viewport. */
export interface AuditBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AuditIssue {
  /** Stable rule code from AUDIT_RULES. */
  code: string;
  severity: AuditSeverity;
  /** Human-readable explanation. Wording may change; match on code instead. */
  message: string;
  /** A short description of the element, such as `select#status`. */
  selector?: string;
  /** What the rule requires, such as `"16px"` or `"h2"`. */
  expected?: string;
  /** What the audit found, such as `"15px"` or `"h4"`. */
  observed?: string;
  /**
   * The element's rendered box. Omitted when there is no layout, as in
   * happy-dom or jsdom. Use it to highlight or crop a screenshot.
   */
  box?: AuditBox;
  /** A concrete repair a person or coding agent can apply. */
  fix?: string;
}

interface IssueDetails {
  expected?: string;
  observed?: string;
  fix?: string;
}

/** Every code auditUI can report. Stable: consumers may match on these. */
export const AUDIT_RULES = [
  "no-em-dash",
  "duplicate-id",
  "font-family-off-scale",
  "font-size-off-scale",
  "focus-outline-removed",
  "heading-order",
  "img-alt",
  "control-label",
  "select-chevron-space",
  "touch-target-size",
  "control-name",
  "text-contrast",
  "layout-overflow",
  "text-clipped",
  "layout-overlap",
  "select-text-collision",
] as const;

export type AuditRule = (typeof AUDIT_RULES)[number];

/** Rules that only run when a team turns them on through `AuditOptions`. */
export const CONFIGURED_RULES = ["banned-copy", "required-pattern"] as const;

/** What a team can set for a rule: report it as a warning or an error, or switch it off. */
export type AuditLevel = "off" | "warning" | "error";

export interface BannedCopy {
  /** A regular expression source, e.g. "\\bsynergy\\b". */
  pattern: string;
  flags?: string;
  /** Shown as the fix, e.g. "Say what it does instead." */
  message?: string;
}

export interface RequiredPattern {
  /** A CSS selector that must match at least one element inside the audited root. */
  selector: string;
  message?: string;
  severity?: AuditSeverity;
}

export interface CustomFinding {
  message: string;
  element?: Element;
  expected?: string;
  observed?: string;
  fix?: string;
}

export interface CustomRuleContext {
  /** Every element in the audited root, root first. */
  elements: Element[];
  /** The short CSS-like selector the audit uses in its own messages. */
  describe(element: Element): string;
}

export interface CustomRule {
  code: string;
  severity?: AuditSeverity;
  check(root: Element, context: CustomRuleContext): CustomFinding[] | null | undefined | void;
}

/**
 * Team settings. Every field is optional; with none set, the audit behaves exactly as
 * it always has. Build and validate these with `mudara/config`.
 */
export interface AuditOptions {
  /** Allowed font sizes in px. Replaces the default type scale. */
  typeScale?: readonly number[];
  /** Allowed primary font families, by name. Mudara's own font tokens stay allowed. */
  fontFamilies?: readonly string[];
  /** Minimum height in px for buttons, links, and form controls. */
  minTargetHeight?: number;
  /** Minimum contrast ratio for normal text. Large text needs 3:1 or this, whichever is lower. */
  minContrast?: number;
  /** Text that must not appear in the rendered page. */
  bannedCopy?: readonly BannedCopy[];
  /** Elements that must be present. */
  required?: readonly RequiredPattern[];
  /** Turn any rule, built in or custom, off, or set its severity. */
  rules?: Readonly<Record<string, AuditLevel>>;
  /** Your own rules. */
  customRules?: readonly CustomRule[];
}

/** The type scale, in px. Font sizes outside it are reported. */
export const TYPE_SCALE_PX: readonly number[] = [12, 13, 14, 16, 18, 20, 24, 30, 36];
const ALLOWED_FONT_SIZES_PX = new Set(TYPE_SCALE_PX);
/** Design token for each scale step that has one. */
export const FONT_SIZE_TOKENS: Readonly<Record<number, string>> = {
  12: "--md-text-xs",
  14: "--md-text-sm",
  16: "--md-text-base",
  18: "--md-text-lg",
  20: "--md-text-xl",
  24: "--md-text-2xl",
  30: "--md-text-3xl",
};
const MAX_SCALE_PX = 36;
/** Smallest height, in px, the touch target rule accepts. */
// Layout can land a designed 40px control at 39.9px, so the check allows half a pixel.
export const MIN_TARGET_PX = 40;
/** Right padding a select needs so text clears the chevron. */
export const MIN_SELECT_RIGHT_PADDING_PX = 36;
/** Overflow smaller than this is subpixel rounding, not a bug. */
const OVERFLOW_TOLERANCE_PX = 1;
/** Boxes must overlap by at least this much on both axes to count. */
const OVERLAP_MIN_PX = 4;
/** Selected text must run this far under an overlay to count. */
const COLLISION_MIN_PX = 2;
/** Siblings compared per parent for overlap, to keep the audit fast on long lists. */
const MAX_OVERLAP_SIBLINGS = 200;

function describe(element: Element): string {
  const id = element.id ? `#${element.id}` : "";
  const className =
    typeof element.className === "string" && element.className.trim()
      ? `.${element.className.trim().replace(/\s+/g, ".")}`
      : "";
  return `${element.tagName.toLowerCase()}${id}${className}`;
}

function computedStyle(element: Element): CSSStyleDeclaration | undefined {
  try {
    return element.ownerDocument?.defaultView?.getComputedStyle(element);
  } catch {
    return undefined;
  }
}

function parseRgb(value: string): { r: number; g: number; b: number; a: number } | undefined {
  // Browsers compute colors as rgb(), but DOM shims such as happy-dom and
  // jsdom return the authored value, so accept hex too.
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim());
  if (hex) {
    let digits = hex[1];
    if (digits.length <= 4) digits = [...digits].map((digit) => digit + digit).join("");
    const channel = (index: number): number => Number.parseInt(digits.slice(index, index + 2), 16);
    return { r: channel(0), g: channel(2), b: channel(4), a: digits.length === 8 ? channel(6) / 255 : 1 };
  }
  const match = /^rgba?\(([^)]+)\)$/.exec(value.trim());
  if (!match) return undefined;
  const parts = match[1].split(",").map((part) => Number.parseFloat(part));
  if (parts.length < 3 || parts.some(Number.isNaN)) return undefined;
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
}

function luminance(color: { r: number; g: number; b: number }): number {
  const channel = (value: number): number => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** `top` drawn at `alpha` opacity over `under`. */
function blend(top: Rgb, alpha: number, under: Rgb): Rgb {
  const mix = (a: number, b: number): number => a * alpha + b * (1 - alpha);
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b) };
}

const rgbText = (color: Rgb): string =>
  `rgb(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)})`;

/**
 * The color text sits on, or undefined when it cannot be known. Translucent
 * layers are composited over what is behind them. A background image or
 * gradient makes the color unknowable. With no opaque background anywhere up
 * the tree, the page shows the browser canvas, which is white unless the page
 * opts into a dark color scheme.
 */
function effectiveBackground(element: Element): Rgb | undefined {
  const layers: Array<{ color: Rgb; alpha: number }> = [];
  let base: Rgb | undefined;
  for (let current: Element | null = element; current && !base; current = current.parentElement) {
    const style = computedStyle(current);
    if (style?.backgroundImage && style.backgroundImage !== "none") return undefined;
    const parsed = style?.backgroundColor ? parseRgb(style.backgroundColor) : undefined;
    if (!parsed || parsed.a <= 0) continue;
    if (parsed.a >= 1) base = parsed;
    else layers.push({ color: parsed, alpha: parsed.a });
  }
  if (!base) {
    const root = element.ownerDocument?.documentElement;
    const scheme = root ? (computedStyle(root)?.colorScheme ?? "") : "";
    if (/dark/.test(scheme)) return undefined;
    base = { r: 255, g: 255, b: 255 };
  }
  let color: Rgb = base;
  for (const layer of layers.reverse()) color = blend(layer.color, layer.alpha, color);
  return color;
}

function accessibleName(element: Element): string {
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    const ownerDocument = element.ownerDocument;
    const text = labelledBy
      .split(/\s+/)
      .map((id) => ownerDocument?.getElementById(id)?.textContent ?? "")
      .join(" ")
      .trim();
    if (text) return text;
  }
  return (
    element.getAttribute("aria-label")?.trim() ??
    ""
  );
}

function hasLabel(input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean {
  if (accessibleName(input)) return true;
  if (input.closest("label")) return true;
  if (input.id) {
    const labels = input.ownerDocument?.querySelectorAll("label");
    if (labels) {
      for (const label of labels) {
        if ((label as HTMLLabelElement).htmlFor === input.id) return true;
      }
    }
  }
  return false;
}

function targetHeight(element: Element): number {
  const input = element as HTMLInputElement;
  if (
    element.tagName === "INPUT" &&
    (input.type === "checkbox" || input.type === "radio")
  ) {
    const label = element.closest("label");
    if (label) return label.getBoundingClientRect().height;
  }
  return element.getBoundingClientRect().height;
}

function boxOf(element: Element): AuditBox | undefined {
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0 || rect.height > 0)) return undefined;
  const round = (value: number): number => Math.round(value * 10) / 10;
  return { x: round(rect.x), y: round(rect.y), width: round(rect.width), height: round(rect.height) };
}

/** The allowed size closest to `size`. Ties go to the larger size, for legibility. */
function nearestFontSize(size: number, scale: Iterable<number> = ALLOWED_FONT_SIZES_PX): number {
  const steps = Array.from(scale);
  let best = steps[0] ?? 16;
  for (const allowed of steps) {
    const distance = Math.abs(allowed - size);
    const bestDistance = Math.abs(best - size);
    if (distance < bestDistance || (distance === bestDistance && allowed > best)) best = allowed;
  }
  return best;
}

function snippet(text: string, around: string, radius = 32): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const index = flat.indexOf(around);
  if (index < 0) return flat.slice(0, radius * 2);
  const start = Math.max(0, index - radius);
  const end = Math.min(flat.length, index + around.length + radius);
  return `${start > 0 ? "..." : ""}${flat.slice(start, end)}${end < flat.length ? "..." : ""}`;
}

/**
 * Flag the mistakes AI-generated interfaces repeat: arbitrary type sizes,
 * random fonts, em dashes, dropdown arrows colliding with text or borders,
 * placeholder-only labels, tiny targets, skipped headings, and low contrast.
 */
// ---- Stylesheet-declared typography and focus styles ----------------------
//
// Inline styles are easy to read; most real UI sets these in stylesheets. We
// read the author's own rules (never browser defaults) and only judge
// declarations the author wrote as plain values:
//  - font-size and font-family written with var(), clamp(), calc(), min(),
//    max() or viewport units are treated as deliberate tokens or fluid type
//    and skipped.
//  - a focus outline removed on :focus or :focus-visible counts only when the
//    element has no other visible focus indicator (a visible outline or a
//    box-shadow on a focus rule, or a replacement in the same rule).
// Rules in cross-origin stylesheets cannot be read and are skipped.

interface AuthoredFacts {
  fontSize?: { rule: string; value: string };
  fontFamily?: { rule: string; value: string };
  outlineRemoved?: { rule: string; value: string };
}

const FLUID_VALUE = /var\(|clamp\(|calc\(|min\(|max\(|\d(em|ex|ch|lh|vw|vh|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|cqw|cqh|%)/i;
const FOCUS_PSEUDO = /:focus-visible|:focus(?![\w-])/g;

function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function activeStyleRules(rules: CSSRuleList, view: Window, out: CSSStyleRule[]): void {
  for (const rule of Array.from(rules)) {
    if (rule.type === 1) {
      out.push(rule as CSSStyleRule);
    } else if (rule.type === 4) {
      const media = rule as CSSMediaRule;
      if (view.matchMedia?.(media.media.mediaText).matches) activeStyleRules(media.cssRules, view, out);
    } else if (rule.type === 12) {
      const condition = (rule as CSSRule & { conditionText?: string }).conditionText;
      const supported = condition ? (view as Window & { CSS?: typeof CSS }).CSS?.supports?.(condition) : false;
      if (supported) activeStyleRules((rule as CSSGroupingRule).cssRules, view, out);
    } else if (rule.constructor?.name === "CSSLayerBlockRule") {
      activeStyleRules((rule as CSSGroupingRule).cssRules, view, out);
    }
  }
}

function readableRules(doc: Document, view: Window): CSSStyleRule[] {
  const out: CSSStyleRule[] = [];
  for (const sheet of Array.from(doc.styleSheets ?? [])) {
    try {
      if (sheet.disabled) continue;
      const media = sheet.media?.mediaText;
      if (media && !view.matchMedia?.(media).matches) continue;
      activeStyleRules(sheet.cssRules, view, out);
    } catch {
      // Cross-origin stylesheet: not readable.
    }
  }
  return out;
}

function matching(root: Element, selector: string, inScope: Set<Element>): Element[] {
  try {
    const found = Array.from(root.querySelectorAll(selector));
    if (root.matches(selector)) found.unshift(root);
    return found.filter((element) => inScope.has(element));
  } catch {
    return [];
  }
}

/** Rough CSS specificity as one comparable number. Good enough to order focus rules. */
function specificity(selector: string): number {
  let rest = selector.replace(/:where\([^)]*\)/g, "").replace(/\[[^\]]*\]/g, "[]");
  const attributes = (rest.match(/\[\]/g) ?? []).length;
  rest = rest.replace(/\[\]/g, "");
  const ids = (rest.match(/#[\w-]+/g) ?? []).length;
  const pseudoElements = (rest.match(/::[\w-]+/g) ?? []).length;
  const pseudoClasses = (rest.replace(/::[\w-]+/g, "").match(/:[\w-]+/g) ?? []).length;
  const classes = (rest.match(/\.[\w-]+/g) ?? []).length;
  const types = (rest.match(/(^|[\s>+~(,])[a-zA-Z][\w-]*/g) ?? []).length;
  return ids * 1e6 + (classes + attributes + pseudoClasses) * 1e3 + types + pseudoElements;
}

function normalizeFamily(value: string): string {
  return value.replace(/["'\s]/g, "").toLowerCase();
}

/** The first family in a font-family list, lowercased, without quotes. */
function primaryFamily(value: string): string {
  return normalizeFamily(value.split(",")[0] ?? "");
}

function visibleOutline(style: CSSStyleDeclaration): boolean {
  const kind = style.outlineStyle;
  const width = style.outlineWidth;
  if (kind && kind !== "none" && kind !== "hidden" && !/^0(px)?$/.test(width)) return true;
  return Boolean(style.boxShadow && style.boxShadow !== "none");
}

function outlineRemoved(style: CSSStyleDeclaration): boolean {
  return style.outlineStyle === "none" || style.outlineStyle === "hidden" || /^0(px)?$/.test(style.outlineWidth);
}

function hasReplacementIndicator(style: CSSStyleDeclaration): boolean {
  if (style.boxShadow && style.boxShadow !== "none") return true;
  return Boolean(style.borderColor || style.border || style.background || style.backgroundColor || style.textDecoration);
}

function collectAuthoredFacts(
  root: Element,
  elements: Element[],
  allowedFamilies: ReadonlySet<string>,
): Map<Element, AuthoredFacts> {
  const facts = new Map<Element, AuthoredFacts>();
  const doc = root.ownerDocument;
  const view = doc?.defaultView;
  if (!doc || !view) return facts;
  const inScope = new Set(elements);
  const facts_for = (element: Element): AuthoredFacts => {
    let entry = facts.get(element);
    if (!entry) facts.set(element, (entry = {}));
    return entry;
  };

  try {
    const rules = readableRules(doc, view);
    const tokens = new Set<string>();
    const rootStyle = view.getComputedStyle(doc.documentElement);
    for (const name of ["--md-font-sans", "--md-font-mono"]) {
      const value = rootStyle.getPropertyValue(name);
      if (value) tokens.add(normalizeFamily(value));
    }

    // The page's base family is the one most elements end up with. A stylesheet
    // that sets the base stack for the whole page is a decision, not a one-off.
    const familyCounts = new Map<string, number>();
    for (const element of elements) {
      const family = normalizeFamily(view.getComputedStyle(element).fontFamily);
      familyCounts.set(family, (familyCounts.get(family) ?? 0) + 1);
    }
    let baseFamily = "";
    let baseCount = 0;
    for (const [family, count] of familyCounts) {
      if (count > baseCount) [baseFamily, baseCount] = [family, count];
    }

    // Focus rules compete through the cascade, so keep the strongest remover and
    // the strongest indicator per element and compare them at the end.
    type Ranked = { spec: number; order: number };
    const removers = new Map<Element, Ranked & { rule: string; value: string }>();
    const providers = new Map<Element, Ranked>();
    const beats = (a: Ranked, b: Ranked) => a.spec > b.spec || (a.spec === b.spec && a.order > b.order);
    let order = 0;

    for (const rule of rules) {
      order += 1;
      const style = rule.style;
      const rawSize = style.fontSize;
      if (rawSize && !FLUID_VALUE.test(rawSize)) {
        for (const element of matching(root, rule.selectorText, inScope)) {
          facts_for(element).fontSize = { rule: rule.selectorText, value: rawSize };
        }
      }
      const rawFamily = style.fontFamily;
      if (rawFamily && !FLUID_VALUE.test(rawFamily) && !CSS_INHERITS.test(rawFamily)) {
        if (!tokens.has(normalizeFamily(rawFamily)) && !allowedFamilies.has(primaryFamily(rawFamily))) {
          for (const element of matching(root, rule.selectorText, inScope)) {
            const computed = normalizeFamily(view.getComputedStyle(element).fontFamily);
            if (computed !== baseFamily) {
              facts_for(element).fontFamily = { rule: rule.selectorText, value: rawFamily };
            }
          }
        }
      }

      if (!style.outlineStyle && !style.outlineWidth && !style.boxShadow) continue;
      for (const part of splitSelectors(rule.selectorText)) {
        if (!/:focus(-visible)?(?![\w-])/.test(part) || /:not\([^)]*:focus/.test(part)) continue;
        const target = part.replace(FOCUS_PSEUDO, "").trim() || "*";
        const ranked = { spec: specificity(part), order };
        for (const element of matching(root, target, inScope)) {
          if (outlineRemoved(style) && !hasReplacementIndicator(style)) {
            const current = removers.get(element);
            if (!current || beats(ranked, current)) {
              removers.set(element, { ...ranked, rule: part, value: style.outline || `outline-style: ${style.outlineStyle}` });
            }
          } else if (visibleOutline(style)) {
            const current = providers.get(element);
            if (!current || beats(ranked, current)) providers.set(element, ranked);
          }
        }
      }
    }
    for (const [element, remover] of removers) {
      const provider = providers.get(element);
      if (!provider || beats(remover, provider)) facts_for(element).outlineRemoved = remover;
    }
  } catch {
    // A stylesheet we cannot interpret must never break the audit.
  }
  return facts;
}

/** An issue together with the element it was raised on, when there is one. */
export interface LocatedIssue {
  issue: AuditIssue;
  element?: Element;
}

export function auditUI(root: Element, options: AuditOptions = {}): AuditIssue[] {
  return auditWithElements(root, options).map((located) => located.issue);
}

/**
 * Like `auditUI`, but keeps each issue's element. Tools that need to act on the
 * element, such as the autofixer, use this. Elements are not serializable, so
 * reports built for people or files should use `auditUI`.
 */
export function auditWithElements(root: Element, options: AuditOptions = {}): LocatedIssue[] {
  const issues: AuditIssue[] = [];
  const located: LocatedIssue[] = [];
  const scale = options.typeScale && options.typeScale.length > 0 ? options.typeScale : TYPE_SCALE_PX;
  const allowedSizes = new Set<number>(scale);
  const scaleText = [...scale].join(", ");
  const maxScale = Math.max(...scale);
  const minTarget = options.minTargetHeight ?? MIN_TARGET_PX;
  const minContrast = options.minContrast ?? 4.5;
  const allowedFamilies = new Set((options.fontFamilies ?? []).map(normalizeFamily));
  const familyList = (options.fontFamilies ?? []).join(", ");
  const add = (
    code: string,
    severity: AuditSeverity,
    message: string,
    element?: Element,
    details: IssueDetails = {},
  ): void => {
    const level = options.rules?.[code];
    if (level === "off") return;
    if (level) severity = level;
    const issue: AuditIssue = {
      code,
      severity,
      message,
      selector: element ? describe(element) : undefined,
    };
    if (details.expected !== undefined) issue.expected = details.expected;
    if (details.observed !== undefined) issue.observed = details.observed;
    const box = element ? boxOf(element) : undefined;
    if (box) issue.box = box;
    if (details.fix !== undefined) issue.fix = details.fix;
    issues.push(issue);
    located.push({ issue, element });
  };

  const elements: Element[] = [];
  if (root instanceof (root.ownerDocument?.defaultView?.Element ?? Object)) {
    elements.push(root);
  }
  elements.push(...Array.from(root.querySelectorAll("*")));

  // Em dashes in rendered copy read as generated filler and break scanning.
  const emDashParents = new Set<Element>();
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as Node;
    if (node.nodeType === 3) {
      if (node.textContent?.includes("\u2014") && node.parentElement) {
        emDashParents.add(node.parentElement);
      }
    } else {
      for (const child of [...node.childNodes].reverse()) stack.push(child);
    }
  }
  for (const element of emDashParents) {
    add(
      "no-em-dash",
      "warning",
      "Replace em dashes in UI copy with a colon, comma, period, or hyphen.",
      element,
      {
        expected: "no em dash",
        observed: snippet(element.textContent ?? "", "\u2014"),
        fix: "Rewrite the sentence with a colon, comma, or period instead of the em dash.",
      },
    );
  }

  const seenIds = new Map<string, Element>();
  let previousHeadingLevel = 0;
  const authored = collectAuthoredFacts(root, elements, allowedFamilies);

  for (const element of elements) {
    const selector = describe(element);
    const htmlElement = element as HTMLElement;
    const style = htmlElement.style;

    if (element.id) {
      if (seenIds.has(element.id)) {
        add("duplicate-id", "error", `Duplicate id "${element.id}" breaks label and ARIA references.`, element, {
          expected: "a unique id",
          observed: `id="${element.id}" used more than once`,
          fix: `Give this element a different id, and update any label for= or aria-* references that should point to it.`,
        });
      } else {
        seenIds.set(element.id, element);
      }
    }

    if (
      style.fontFamily &&
      !CSS_INHERITS.test(style.fontFamily) &&
      !style.fontFamily.includes("var(--md-font") &&
      !allowedFamilies.has(primaryFamily(style.fontFamily))
    ) {
      add(
        "font-family-off-scale",
        "warning",
        allowedFamilies.size > 0
          ? `${selector} sets a font family that is not on the team list (${familyList}).`
          : `${selector} sets a one-off font family. Use the Mudara type tokens instead of ad hoc fonts.`,
        element,
        {
          expected: allowedFamilies.size > 0 ? `one of: ${familyList}` : "var(--md-font-sans) or var(--md-font-mono)",
          observed: style.fontFamily,
          fix:
            allowedFamilies.size > 0
              ? `Use one of the team fonts (${familyList}), or remove the inline font-family so the element inherits it.`
              : "Remove the inline font-family so the element inherits var(--md-font-sans), or use var(--md-font-mono) for code.",
        },
      );
    }
    if (style.fontSize) {
      const size = Number.parseFloat(style.fontSize);
      if (style.fontSize.endsWith("px") && !allowedSizes.has(size)) {
        const nearest = nearestFontSize(size, scale);
        const token = FONT_SIZE_TOKENS[nearest];
        add(
          "font-size-off-scale",
          "warning",
          `${selector} uses ${style.fontSize}, which is outside the type scale (${scaleText}).`,
          element,
          {
            expected: `${nearest}px`,
            observed: style.fontSize,
            fix: token
              ? `Set font-size to var(${token}) (${nearest}px).`
              : `Set font-size to ${nearest}px, the nearest size on the scale.`,
          },
        );
      }
    }
    if (style.outline && /(^|\s)(none|0)(\s|$)/.test(style.outline)) {
      add(
        "focus-outline-removed",
        "error",
        `${selector} removes its focus outline. Keep a visible focus indicator.`,
        element,
        {
          expected: "a visible focus indicator",
          observed: `outline: ${style.outline}`,
          fix: "Remove the inline outline, or replace it with a :focus-visible style such as outline: 2px solid var(--md-accent).",
        },
      );
    }

    const facts = authored.get(element);
    if (facts) {
      const view = element.ownerDocument.defaultView;
      const computed = view?.getComputedStyle(element);
      if (facts.fontFamily && !style.fontFamily) {
        add(
          "font-family-off-scale",
          "warning",
          `${selector} gets a one-off font family from "${facts.fontFamily.rule}". Use the Mudara type tokens instead of ad hoc fonts.`,
          element,
          {
            expected: "var(--md-font-sans) or var(--md-font-mono)",
            observed: facts.fontFamily.value,
            fix: `In the rule "${facts.fontFamily.rule}", remove font-family so the element inherits var(--md-font-sans), or use var(--md-font-mono) for code.`,
          },
        );
      }
      if (facts.fontSize && !style.fontSize && computed) {
        const size = Number.parseFloat(computed.fontSize);
        // Above the top of the scale is display type, a layout decision.
        const display = size > maxScale;
        if (Number.isFinite(size) && !display && !allowedSizes.has(Math.round(size * 100) / 100)) {
          const nearest = nearestFontSize(size, scale);
          const token = FONT_SIZE_TOKENS[nearest];
          add(
            "font-size-off-scale",
            "warning",
            `${selector} gets ${computed.fontSize} from "${facts.fontSize.rule}", which is outside the type scale (${scaleText}).`,
            element,
            {
              expected: `${nearest}px`,
              observed: computed.fontSize,
              fix: token
                ? `In the rule "${facts.fontSize.rule}", set font-size to var(${token}) (${nearest}px).`
                : `In the rule "${facts.fontSize.rule}", set font-size to ${nearest}px, the nearest size on the scale.`,
            },
          );
        }
      }
      const inlineOutlineRemoved = Boolean(style.outline && /(^|\s)(none|0)(\s|$)/.test(style.outline));
      if (facts.outlineRemoved && !inlineOutlineRemoved) {
        add(
          "focus-outline-removed",
          "error",
          `${selector} removes its focus outline in "${facts.outlineRemoved.rule}". Keep a visible focus indicator.`,
          element,
          {
            expected: "a visible focus indicator",
            observed: facts.outlineRemoved.value,
            fix: `In the rule "${facts.outlineRemoved.rule}", remove the outline: none, or replace it with a :focus-visible style such as outline: 2px solid var(--md-accent).`,
          },
        );
      }
    }

    const heading = /^H([1-6])$/.exec(element.tagName);
    if (heading) {
      const level = Number(heading[1]);
      if (previousHeadingLevel > 0 && level > previousHeadingLevel + 1) {
        add(
          "heading-order",
          "warning",
          `${selector} skips from h${previousHeadingLevel} to h${level}. Headings should not skip levels.`,
          element,
          {
            expected: `h${previousHeadingLevel + 1}`,
            observed: `h${level}`,
            fix: `Change this heading to <h${previousHeadingLevel + 1}>, and style it with a class if it needs to look smaller.`,
          },
        );
      }
      previousHeadingLevel = level;
    }

    if (element.tagName === "IMG" && !element.hasAttribute("alt")) {
      add("img-alt", "error", `${selector} is missing alt text. Use alt="" only for decorative images.`, element, {
        expected: 'an alt attribute: a description, or alt="" if decorative',
        observed: "no alt attribute",
        fix: 'Add alt="..." describing what the image shows, or alt="" if it is purely decorative.',
      });
    }

    const isFormControl =
      element.tagName === "SELECT" ||
      element.tagName === "TEXTAREA" ||
      (element.tagName === "INPUT" &&
        !["hidden", "submit", "button", "reset"].includes(
          (element as HTMLInputElement).type,
        ));
    if (isFormControl) {
      const control = element as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
      if (!hasLabel(control)) {
        const placeholder = "placeholder" in control ? control.placeholder : "";
        add(
          "control-label",
          "error",
          placeholder
            ? `${selector} relies on placeholder text as its only label. Add a visible label.`
            : `${selector} has no accessible label.`,
          element,
          {
            expected: "a visible <label>",
            observed: placeholder ? `placeholder "${placeholder}" only` : "no label",
            fix: control.id
              ? `Add <label for="${control.id}">...</label> before the control, or use Mudara's Field.`
              : "Give the control an id and add <label for=\"that-id\">...</label>, or wrap it in a <label>, or use Mudara's Field.",
          },
        );
      }
    }

    if (element.tagName === "SELECT") {
      const paddingRight = Number.parseFloat(computedStyle(element)?.paddingRight ?? "");
      if (Number.isFinite(paddingRight) && paddingRight > 0 && paddingRight < MIN_SELECT_RIGHT_PADDING_PX) {
        add(
          "select-chevron-space",
          "error",
          `${selector} has only ${paddingRight}px of right padding, so text can collide with the dropdown arrow or border. Reserve at least ${MIN_SELECT_RIGHT_PADDING_PX}px.`,
          element,
          {
            expected: `padding-right >= ${MIN_SELECT_RIGHT_PADDING_PX}px`,
            observed: `padding-right: ${paddingRight}px`,
            fix: `Set padding-right to at least ${MIN_SELECT_RIGHT_PADDING_PX}px, or use Mudara's Select, which reserves 44px for the chevron.`,
          },
        );
      }
    }

    const isInteractive =
      element.tagName === "BUTTON" ||
      element.tagName === "SELECT" ||
      element.tagName === "TEXTAREA" ||
      (element.tagName === "INPUT" && (element as HTMLInputElement).type !== "hidden") ||
      (element.tagName === "A" && element.hasAttribute("href"));
    if (isInteractive && !inClosedDetails(element)) {
      const height = targetHeight(element);
      if (height > 0 && height < minTarget - 0.5) {
        add(
          "touch-target-size",
          "warning",
          `${selector} is ${Math.round(height)}px tall. Interactive targets should be at least ${minTarget}px.`,
          element,
          {
            expected: `height >= ${minTarget}px`,
            observed: `height: ${Math.round(height)}px`,
            fix: `Set min-height: ${minTarget}px (Mudara primitives use 44px), or add vertical padding.`,
          },
        );
      }
      const name =
        accessibleName(element) || element.textContent?.trim() || "";
      const isIconOnlyControl =
        element.tagName === "BUTTON" ||
        element.tagName === "A" ||
        (element.tagName === "INPUT" &&
          ["button", "submit", "reset"].includes((element as HTMLInputElement).type));
      if (isIconOnlyControl && !name) {
        add(
          "control-name",
          "error",
          `${selector} has no accessible name. Icon-only controls need an aria-label.`,
          element,
          {
            expected: "an accessible name",
            observed: "no text, aria-label, or aria-labelledby",
            fix: 'Add aria-label="..." naming the action, such as aria-label="Close dialog".',
          },
        );
      }
    }

    const directText = Array.from(element.childNodes).some(
      (child) => child.nodeType === 3 && child.textContent?.trim(),
    );
    if (directText) {
      const computed = computedStyle(element);
      const parsedForeground = computed?.color ? parseRgb(computed.color) : undefined;
      const background = effectiveBackground(element);
      const foreground =
        parsedForeground && background && parsedForeground.a > 0
          ? blend(parsedForeground, parsedForeground.a, background)
          : undefined;
      if (foreground && background) {
        const foregroundLuminance = luminance(foreground);
        const backgroundLuminance = luminance(background);
        const ratio =
          (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
          (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
        const fontSize = Number.parseFloat(computed?.fontSize ?? "");
        const bold = Number.parseInt(computed?.fontWeight ?? "", 10) >= 700;
        const largeText = fontSize >= 24 || (fontSize >= 18.66 && bold);
        const required = largeText ? Math.min(3, minContrast) : minContrast;
        if (ratio < required) {
          add(
            "text-contrast",
            "warning",
            `${selector} has a contrast ratio of ${ratio.toFixed(2)}:1, below the ${required}:1 needed for its text size.`,
            element,
            {
              expected: `>= ${required}:1`,
              observed: `${ratio.toFixed(2)}:1 (${rgbText(foreground)} on ${rgbText(background)})`,
              fix: "Use var(--md-text) or var(--md-text-muted) for text, or darken the text or lighten the background until the ratio passes.",
            },
          );
        }
      }
    }
  }

  auditLayout(root, elements, add);
  auditConfigured(root, elements, options, add);

  return located;
}

/** Banned copy, required patterns, and custom rules. All of them are off unless configured. */
function auditConfigured(root: Element, elements: Element[], options: AuditOptions, add: AddIssue): void {
  for (const banned of options.bannedCopy ?? []) {
    let pattern: RegExp;
    try {
      pattern = new RegExp(banned.pattern, banned.flags ?? "i");
    } catch {
      add("banned-copy", "error", `The banned-copy pattern /${banned.pattern}/ is not a valid regular expression.`);
      continue;
    }
    const reported = new Set<Element>();
    const stack: Node[] = [root];
    while (stack.length > 0) {
      const node = stack.pop() as Node;
      if (node.nodeType === 3) {
        const text = node.textContent ?? "";
        const match = pattern.exec(text);
        const parent = node.parentElement;
        if (match && parent && !reported.has(parent) && !/^(SCRIPT|STYLE)$/.test(parent.tagName)) {
          reported.add(parent);
          add(
            "banned-copy",
            "warning",
            `${describe(parent)} contains banned copy: "${match[0]}".`,
            parent,
            {
              expected: `no text matching /${banned.pattern}/`,
              observed: snippet(text, match[0]),
              fix: banned.message ?? `Reword the text so it does not match /${banned.pattern}/.`,
            },
          );
        }
        pattern.lastIndex = 0;
      } else {
        for (const child of [...node.childNodes].reverse()) stack.push(child);
      }
    }
  }

  for (const need of options.required ?? []) {
    let found: boolean;
    try {
      found = root.matches(need.selector) || root.querySelector(need.selector) !== null;
    } catch {
      add("required-pattern", "error", `The required selector "${need.selector}" is not valid CSS.`);
      continue;
    }
    if (!found) {
      add(
        "required-pattern",
        need.severity ?? "warning",
        `Nothing matches the required selector "${need.selector}".`,
        undefined,
        {
          expected: `an element matching ${need.selector}`,
          observed: "no match",
          fix: need.message ?? `Add an element that matches ${need.selector}.`,
        },
      );
    }
  }

  const context: CustomRuleContext = { elements, describe };
  for (const rule of options.customRules ?? []) {
    let findings: CustomFinding[] | null | undefined | void;
    try {
      findings = rule.check(root, context);
    } catch (error) {
      add("rule-error", "error", `The custom rule "${rule.code}" threw: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    for (const finding of findings ?? []) {
      add(rule.code, rule.severity ?? "warning", finding.message, finding.element, {
        expected: finding.expected,
        observed: finding.observed,
        fix: finding.fix,
      });
    }
  }
}

type AddIssue = (
  code: string,
  severity: AuditSeverity,
  message: string,
  element?: Element,
  details?: IssueDetails,
) => void;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function rectOf(element: Element): Rect | undefined {
  const rect = element.getBoundingClientRect();
  if (!(rect.width > 0 && rect.height > 0)) return undefined;
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
}

function intersection(a: Rect, b: Rect): { width: number; height: number } {
  return {
    width: Math.min(a.right, b.right) - Math.max(a.left, b.left),
    height: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
  };
}

function hasDirectText(element: Element): boolean {
  return Array.from(element.childNodes).some(
    (child) => child.nodeType === 3 && Boolean(child.textContent?.trim()),
  );
}

function isInteractive(element: Element): boolean {
  return (
    element.tagName === "BUTTON" ||
    element.tagName === "SELECT" ||
    element.tagName === "TEXTAREA" ||
    (element.tagName === "INPUT" && (element as HTMLInputElement).type !== "hidden") ||
    (element.tagName === "A" && element.hasAttribute("href"))
  );
}

/**
 * A font-family of inherit, initial, unset or revert names no family, so it is not a
 * one-off font. This is what `font: inherit` on a button or input writes.
 */
const CSS_INHERITS = /^\s*(inherit|initial|unset|revert|revert-layer)\s*$/i;

/**
 * True for an element inside the content of a closed <details>. The browser does not
 * render that content, so it has no tap target to measure and nothing that can overflow.
 * The <summary> stays visible.
 */
function inClosedDetails(element: Element): boolean {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (node.tagName !== "DETAILS" || node.hasAttribute("open")) continue;
    const summary = Array.from(node.children).find((child) => child.tagName === "SUMMARY");
    if (!(summary && summary.contains(element))) return true;
  }
  return false;
}

/** Hidden, transparent, or explicitly decorative: never a collision victim or culprit. */
function isDecorative(element: Element, style: CSSStyleDeclaration | undefined): boolean {
  if (element.closest('[aria-hidden="true"]')) return true;
  if (!style) return false;
  return (
    style.pointerEvents === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse" ||
    style.opacity === "0"
  );
}

/** Carries text or something to interact with, so covering it hides information. */
function bearsContent(element: Element): boolean {
  if (isInteractive(element)) return true;
  if (element.textContent?.trim()) return true;
  return element.querySelector("button, select, textarea, input, a[href]") !== null;
}

function px(value: string | undefined): number {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

const NO_OWN_OVERFLOW = new Set(["SELECT", "INPUT", "TEXTAREA", "IMG", "SVG", "VIDEO", "CANVAS", "IFRAME", "HTML", "BODY"]);

/**
 * Geometry rules. They read rendered boxes, so they only run where layout
 * exists. In happy-dom or jsdom every box is empty and these rules stay silent.
 */
function auditLayout(root: Element, elements: Element[], add: AddIssue): void {
  const view = root.ownerDocument?.defaultView;
  const styles = new Map<Element, CSSStyleDeclaration | undefined>();
  const styleOf = (element: Element): CSSStyleDeclaration | undefined => {
    if (!styles.has(element)) styles.set(element, computedStyle(element));
    return styles.get(element);
  };
  const laidOut = elements.filter((element) => rectOf(element) !== undefined && !inClosedDetails(element));
  if (laidOut.length === 0) return;

  // Overflow and clipping. Measured from the boxes of text runs and in-flow
  // children, not scrollWidth, which also counts absolutely positioned
  // decoration and glyph overhang.
  const doc = root.ownerDocument;
  const isInlineLevel = (element: Element): boolean => {
    const display = styleOf(element)?.display ?? "";
    return display === "inline" || display === "contents";
  };
  /** Text nodes whose nearest block-level ancestor is `block`. */
  const ownText = (block: Element): Text[] => {
    const found: Text[] = [];
    const visit = (node: Node): void => {
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType === 3) {
          if (child.textContent?.trim()) found.push(child as Text);
        } else if (child.nodeType === 1 && isInlineLevel(child as Element)) {
          visit(child);
        }
      }
    };
    visit(block);
    return found;
  };
  const textRects = (text: Text): Rect[] => {
    if (!doc) return [];
    const range = doc.createRange();
    range.selectNodeContents(text);
    return Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
  };
  const lineHeight = (element: Element): number => {
    const style = styleOf(element);
    const value = px(style?.lineHeight);
    return value > 0 ? value : px(style?.fontSize) * 1.2;
  };
  const truncatesOnPurpose = (element: Element, axis: "x" | "y"): boolean => {
    const style = styleOf(element);
    if (!style) return false;
    if (axis === "x") return style.textOverflow === "ellipsis";
    const clamp = style.getPropertyValue("-webkit-line-clamp");
    return Boolean(clamp) && clamp !== "none";
  };
  /** Padding box: content may sit in padding, but not past the border. */
  const innerBox = (element: Element): Rect => {
    const rect = rectOf(element) as Rect;
    const style = styleOf(element);
    return {
      left: rect.left + px(style?.borderLeftWidth),
      top: rect.top + px(style?.borderTopWidth),
      right: rect.right - px(style?.borderRightWidth),
      bottom: rect.bottom - px(style?.borderBottomWidth),
    };
  };
  /** How far `rect` reaches past `box` on each axis, in px. */
  const beyond = (rect: Rect, box: Rect): { x: number; y: number } => ({
    x: Math.max(rect.right - box.right, box.left - rect.left, 0),
    y: Math.max(rect.bottom - box.bottom, box.top - rect.top, 0),
  });

  const blocks = laidOut.filter((element) => {
    if (NO_OWN_OVERFLOW.has(element.tagName.toUpperCase()) || element.closest("svg")) return false;
    return !isInlineLevel(element) && !isDecorative(element, styleOf(element));
  });

  // Text cut off by an overflow: hidden or clip container.
  const clippers = new Map<Element, { axis: "x" | "y"; amount: number }>();
  for (const container of blocks) {
    const style = styleOf(container);
    if (!style) continue;
    const clipsX = style.overflowX === "hidden" || style.overflowX === "clip";
    const clipsY = style.overflowY === "hidden" || style.overflowY === "clip";
    if (!clipsX && !clipsY) continue;
    const box = innerBox(container);
    let worst: { axis: "x" | "y"; amount: number } | undefined;
    for (const block of blocks.filter((candidate) => container.contains(candidate))) {
      if (isDecorative(block, styleOf(block))) continue;
      // Text inside a nested scroll container is reachable by scrolling.
      let scroller = block === container ? null : block;
      let scrolls = false;
      while (scroller && scroller !== container) {
        const overflow = styleOf(scroller);
        if (overflow && /auto|scroll/.test(`${overflow.overflowX} ${overflow.overflowY}`)) scrolls = true;
        scroller = scroller.parentElement;
      }
      if (scrolls) continue;
      for (const text of ownText(block)) {
        for (const rect of textRects(text)) {
          const reach = beyond(rect, box);
          if (clipsX && reach.x > OVERFLOW_TOLERANCE_PX && !truncatesOnPurpose(block, "x") && !truncatesOnPurpose(container, "x")) {
            if (!worst || reach.x > worst.amount) worst = { axis: "x", amount: reach.x };
          }
          if (clipsY && reach.y > lineHeight(block) / 2 && !truncatesOnPurpose(block, "y") && !truncatesOnPurpose(container, "y")) {
            if (!worst || reach.y > worst.amount) worst = { axis: "y", amount: reach.y };
          }
        }
      }
    }
    if (worst) clippers.set(container, worst);
  }
  for (const [container, { axis, amount }] of clippers) {
    // Report the innermost clipping container only.
    if ([...clippers.keys()].some((other) => other !== container && container.contains(other))) continue;
    const style = styleOf(container) as CSSStyleDeclaration;
    const direction = axis === "x" ? "horizontally" : "vertically";
    add(
      "text-clipped",
      "warning",
      `${describe(container)} cuts off ${Math.round(amount)}px of text ${direction}.`,
      container,
      {
        expected: "all text visible, or deliberate truncation",
        observed: `${Math.round(amount)}px of text clipped ${direction} (overflow: ${axis === "x" ? style.overflowX : style.overflowY})`,
        fix: "Let the text wrap or give the container room. To truncate on purpose, use text-overflow: ellipsis or line-clamp and expose the full text, for example in a title.",
      },
    );
  }

  // Content that spills visibly outside its box.
  const insideClipper = (element: Element): boolean => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (clippers.has(node)) return true;
    }
    return clippers.has(element);
  };
  /** An ancestor scrolls on this axis, so content past the edge is reachable. */
  const insideScroller = (element: Element, axis: "x" | "y"): boolean => {
    for (let node = element.parentElement; node; node = node.parentElement) {
      if (node.tagName === "HTML" || node.tagName === "BODY") break;
      const overflow = axis === "x" ? styleOf(node)?.overflowX : styleOf(node)?.overflowY;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
    return false;
  };
  for (const container of blocks) {
    const style = styleOf(container);
    if (!style || insideClipper(container)) continue;
    const box = innerBox(container);
    const spillX = style.overflowX === "visible" && !insideScroller(container, "x");
    const spillY = style.overflowY === "visible" && !insideScroller(container, "y");
    if (!spillX && !spillY) continue;

    // An in-flow child that is wider or taller than its container.
    let culprit: { element: Element; axis: "x" | "y"; amount: number } | undefined;
    for (const child of Array.from(container.children)) {
      if (!rectOf(child) || isInlineLevel(child) || inClosedDetails(child)) continue;
      const childStyle = styleOf(child);
      if (isDecorative(child, childStyle)) continue;
      if (childStyle?.position === "absolute" || childStyle?.position === "fixed") continue;
      // Transforms are visual effects, such as entrance animations, not layout.
      if (childStyle?.transform && childStyle.transform !== "none") continue;
      const reach = beyond(rectOf(child) as Rect, box);
      if (spillX && reach.x > OVERFLOW_TOLERANCE_PX && (!culprit || reach.x > culprit.amount)) {
        culprit = { element: child, axis: "x", amount: reach.x };
      }
      if (spillY && reach.y > OVERFLOW_TOLERANCE_PX && (!culprit || reach.y > culprit.amount)) {
        culprit = { element: child, axis: "y", amount: reach.y };
      }
    }
    // Or the container's own text running out of it.
    let textSpill: { axis: "x" | "y"; amount: number } | undefined;
    for (const text of ownText(container)) {
      for (const rect of textRects(text)) {
        const reach = beyond(rect, box);
        if (spillX && reach.x > OVERFLOW_TOLERANCE_PX && (!textSpill || reach.x > textSpill.amount)) {
          textSpill = { axis: "x", amount: reach.x };
        }
        if (spillY && reach.y > lineHeight(container) / 2 && (!textSpill || reach.y > textSpill.amount)) {
          textSpill = { axis: "y", amount: reach.y };
        }
      }
    }

    if (culprit) {
      const edge = culprit.axis === "x" ? "right" : "bottom";
      const amount = Math.round(culprit.amount);
      add(
        "layout-overflow",
        "error",
        `${describe(culprit.element)} extends ${amount}px past the ${edge} edge of ${describe(container)}.`,
        culprit.element,
        {
          expected: "content inside its container",
          observed: `extends ${amount}px past the ${edge} edge of ${describe(container)}`,
          fix:
            culprit.axis === "x"
              ? "Cap the child with max-width: 100% (and box-sizing: border-box), let it shrink, or make the container scroll with overflow-x: auto."
              : "Remove the container's fixed height so it grows with its content, or make it scroll with overflow-y: auto.",
        },
      );
    } else if (textSpill) {
      const edge = textSpill.axis === "x" ? "right" : "bottom";
      const amount = Math.round(textSpill.amount);
      add(
        "layout-overflow",
        "error",
        `${describe(container)} has text that extends ${amount}px past its ${edge} edge.`,
        container,
        {
          expected: "text inside its container",
          observed: `text extends ${amount}px past its ${edge} edge`,
          fix:
            textSpill.axis === "x"
              ? "Let long strings wrap with overflow-wrap: anywhere, or make the container scroll with overflow-x: auto."
              : "Remove the fixed height so the container grows with its text, or make it scroll with overflow-y: auto.",
        },
      );
    }
  }

  // Sibling overlap.
  const parents = new Set<Element>();
  for (const element of laidOut) if (element.parentElement) parents.add(element.parentElement);
  for (const parent of parents) {
    const siblings = Array.from(parent.children)
      .slice(0, MAX_OVERLAP_SIBLINGS)
      .filter((child) => {
        if (!rectOf(child) || !bearsContent(child) || inClosedDetails(child)) return false;
        const style = styleOf(child);
        // Fixed and sticky elements are checked against all content below.
        if (style?.position === "fixed" || style?.position === "sticky") return false;
        return !isDecorative(child, style);
      });
    for (let later = 1; later < siblings.length; later++) {
      for (let earlier = 0; earlier < later; earlier++) {
        const a = rectOf(siblings[earlier]) as Rect;
        const b = rectOf(siblings[later]) as Rect;
        const overlap = intersection(a, b);
        if (overlap.width < OVERLAP_MIN_PX || overlap.height < OVERLAP_MIN_PX) continue;
        const size = `${Math.round(overlap.width)} x ${Math.round(overlap.height)}px`;
        add(
          "layout-overlap",
          "error",
          `${describe(siblings[later])} overlaps ${describe(siblings[earlier])} by ${size}, so one hides part of the other.`,
          siblings[later],
          {
            expected: "no overlap between content",
            observed: `overlaps ${describe(siblings[earlier])} by ${size}`,
            fix: "Remove the negative margin, offset, or transform that pulls them together, and space them with gap or margin.",
          },
        );
        break;
      }
    }
  }

  // Fixed and sticky elements covering content. Only meaningful before scrolling.
  const scrolled = (view?.scrollX ?? 0) !== 0 || (view?.scrollY ?? 0) !== 0;
  if (!scrolled) {
    for (const overlay of laidOut) {
      const position = styleOf(overlay)?.position;
      if (position !== "fixed" && position !== "sticky") continue;
      if (isDecorative(overlay, styleOf(overlay)) || !bearsContent(overlay)) continue;
      const area = rectOf(overlay) as Rect;
      for (const victim of laidOut) {
        if (victim === overlay || overlay.contains(victim) || victim.contains(overlay)) continue;
        if (!(hasDirectText(victim) || isInteractive(victim))) continue;
        if (isDecorative(victim, styleOf(victim))) continue;
        const overlap = intersection(area, rectOf(victim) as Rect);
        if (overlap.width < OVERLAP_MIN_PX || overlap.height < OVERLAP_MIN_PX) continue;
        const size = `${Math.round(overlap.width)} x ${Math.round(overlap.height)}px`;
        add(
          "layout-overlap",
          "error",
          `${describe(overlay)} is ${position} and covers ${describe(victim)} by ${size} before the page is scrolled.`,
          overlay,
          {
            expected: `content clear of the ${position} element`,
            observed: `covers ${describe(victim)} by ${size}`,
            fix: `Offset the content by the ${position} element's size, for example with padding-top on the page and scroll-padding-top, or let it scroll with the page.`,
          },
        );
        break;
      }
    }
  }

  // Selected text running under an overlay chevron.
  const canvas = root.ownerDocument?.createElement("canvas");
  let context: CanvasRenderingContext2D | null = null;
  try {
    context = canvas?.getContext("2d") ?? null;
  } catch {
    context = null;
  }
  if (!context) return;
  for (const element of laidOut) {
    if (element.tagName !== "SELECT") continue;
    const select = element as HTMLSelectElement;
    const style = styleOf(select);
    const rect = rectOf(select);
    if (!style || !rect) continue;
    const text = select.options[select.selectedIndex]?.text?.trim() ?? "";
    if (!text) continue;
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const textLeft = rect.left + px(style.borderLeftWidth) + px(style.paddingLeft);
    const contentRight = rect.right - px(style.borderRightWidth) - px(style.paddingRight);
    const textRight = Math.min(textLeft + context.measureText(text).width, contentRight);
    const run: Rect = { left: textLeft, top: rect.top, right: textRight, bottom: rect.bottom };
    for (const overlay of Array.from(select.parentElement?.children ?? [])) {
      if (overlay === select) continue;
      const overlayRect = rectOf(overlay);
      if (!overlayRect) continue;
      const overlap = intersection(run, overlayRect);
      if (overlap.width < COLLISION_MIN_PX || overlap.height < COLLISION_MIN_PX) continue;
      add(
        "select-text-collision",
        "error",
        `${describe(select)} shows "${text}", which runs ${Math.round(overlap.width)}px under ${describe(overlay)}.`,
        select,
        {
          expected: "selected text ends before the chevron",
          observed: `text runs ${Math.round(overlap.width)}px under ${describe(overlay)}`,
          fix: "Reserve the chevron's width in padding-right (Mudara's Select reserves 44px), or position the chevron inside that padding.",
        },
      );
      break;
    }
  }
}
