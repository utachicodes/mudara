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
] as const;

export type AuditRule = (typeof AUDIT_RULES)[number];

const ALLOWED_FONT_SIZES_PX = new Set([12, 13, 14, 16, 18, 20, 24, 30, 36]);
const FONT_SIZE_TOKENS: Record<number, string> = {
  12: "--md-text-xs",
  14: "--md-text-sm",
  16: "--md-text-base",
  18: "--md-text-lg",
  20: "--md-text-xl",
  24: "--md-text-2xl",
  30: "--md-text-3xl",
};
const MIN_TARGET_PX = 40;
const MIN_SELECT_RIGHT_PADDING_PX = 36;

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

function effectiveBackground(element: Element): string | undefined {
  let current: Element | null = element;
  while (current) {
    const background = computedStyle(current)?.backgroundColor;
    const parsed = background ? parseRgb(background) : undefined;
    if (parsed && parsed.a > 0) return background;
    current = current.parentElement;
  }
  return undefined;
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
function nearestFontSize(size: number): number {
  let best = 16;
  for (const allowed of ALLOWED_FONT_SIZES_PX) {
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
export function auditUI(root: Element): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const add = (
    code: string,
    severity: AuditSeverity,
    message: string,
    element?: Element,
    details: IssueDetails = {},
  ): void => {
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

    if (style.fontFamily && !style.fontFamily.includes("var(--md-font")) {
      add(
        "font-family-off-scale",
        "warning",
        `${selector} sets a one-off font family. Use the Mudara type tokens instead of ad hoc fonts.`,
        element,
        {
          expected: "var(--md-font-sans) or var(--md-font-mono)",
          observed: style.fontFamily,
          fix: "Remove the inline font-family so the element inherits var(--md-font-sans), or use var(--md-font-mono) for code.",
        },
      );
    }
    if (style.fontSize) {
      const size = Number.parseFloat(style.fontSize);
      if (style.fontSize.endsWith("px") && !ALLOWED_FONT_SIZES_PX.has(size)) {
        const nearest = nearestFontSize(size);
        const token = FONT_SIZE_TOKENS[nearest];
        add(
          "font-size-off-scale",
          "warning",
          `${selector} uses ${style.fontSize}, which is outside the type scale (12, 13, 14, 16, 18, 20, 24, 30, 36).`,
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
    if (isInteractive) {
      const height = targetHeight(element);
      if (height > 0 && height < MIN_TARGET_PX) {
        add(
          "touch-target-size",
          "warning",
          `${selector} is ${Math.round(height)}px tall. Interactive targets should be at least ${MIN_TARGET_PX}px.`,
          element,
          {
            expected: `height >= ${MIN_TARGET_PX}px`,
            observed: `height: ${Math.round(height)}px`,
            fix: `Set min-height: ${MIN_TARGET_PX}px (Mudara primitives use 44px), or add vertical padding.`,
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
      const foreground = computed?.color ? parseRgb(computed.color) : undefined;
      const backgroundValue = effectiveBackground(element);
      const background = backgroundValue ? parseRgb(backgroundValue) : undefined;
      if (foreground && background && foreground.a > 0 && background.a > 0) {
        const foregroundLuminance = luminance(foreground);
        const backgroundLuminance = luminance(background);
        const ratio =
          (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
          (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
        const fontSize = Number.parseFloat(computed?.fontSize ?? "");
        const bold = Number.parseInt(computed?.fontWeight ?? "", 10) >= 700;
        const largeText = fontSize >= 24 || (fontSize >= 18.66 && bold);
        const required = largeText ? 3 : 4.5;
        if (ratio < required) {
          add(
            "text-contrast",
            "warning",
            `${selector} has a contrast ratio of ${ratio.toFixed(2)}:1, below the ${required}:1 needed for its text size.`,
            element,
            {
              expected: `>= ${required}:1`,
              observed: `${ratio.toFixed(2)}:1 (${computed?.color} on ${backgroundValue})`,
              fix: "Use var(--md-text) or var(--md-text-muted) for text, or darken the text or lighten the background until the ratio passes.",
            },
          );
        }
      }
    }
  }

  return issues;
}
