export type AuditSeverity = "error" | "warning";

export interface AuditIssue {
  code: string;
  severity: AuditSeverity;
  message: string;
  selector?: string;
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
  ): void => {
    issues.push({
      code,
      severity,
      message,
      selector: element ? describe(element) : undefined,
    });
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
        add("duplicate-id", "error", `Duplicate id "${element.id}" breaks label and ARIA references.`, element);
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
      );
    }
    if (style.fontSize) {
      const size = Number.parseFloat(style.fontSize);
      if (style.fontSize.endsWith("px") && !ALLOWED_FONT_SIZES_PX.has(size)) {
        add(
          "font-size-off-scale",
          "warning",
          `${selector} uses ${style.fontSize}, which is outside the type scale (12, 13, 14, 16, 18, 20, 24, 30, 36).`,
          element,
        );
      }
    }
    if (style.outline && /(^|\s)(none|0)(\s|$)/.test(style.outline)) {
      add(
        "focus-outline-removed",
        "error",
        `${selector} removes its focus outline. Keep a visible focus indicator.`,
        element,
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
        );
      }
      previousHeadingLevel = level;
    }

    if (element.tagName === "IMG" && !element.hasAttribute("alt")) {
      add("img-alt", "error", `${selector} is missing alt text. Use alt="" only for decorative images.`, element);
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
          );
        }
      }
    }
  }

  return issues;
}
