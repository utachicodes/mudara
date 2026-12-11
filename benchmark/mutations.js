// Defect seeding for the audit benchmark. Runs inside the browser page.
//
// Each mutation takes a clean page (`host`) and a seeded random function, picks
// an eligible element, and introduces one defect. It returns null when the page
// has nothing eligible, or `{ description, verify }`. `verify` runs after the
// change and confirms the page really has the defect (a negative margin that
// does not overlap anything is not a seeded overlap). The runner discards a
// seed whose check fails, so a miss is always the audit's miss, never a bad seed.

/** mulberry32: a tiny seeded PRNG, so every run picks the same targets. */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (items, random) => (items.length ? items[Math.floor(random() * items.length)] : null);
const all = (host) => Array.from(host.querySelectorAll("*")).filter((el) => !el.closest("style, script"));
const label = (el) => {
  const id = el.id ? `#${el.id}` : "";
  const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : "";
  return `${el.tagName.toLowerCase()}${id}${cls}`;
};
const rectOf = (el) => el.getBoundingClientRect();
const shown = (el) => rectOf(el).width > 0 && rectOf(el).height > 0;
const directText = (el) =>
  Array.from(el.childNodes).filter((node) => node.nodeType === 3 && node.textContent.trim().length > 0);
const textElements = (host) => all(host).filter((el) => shown(el) && directText(el).length > 0);
const INTERACTIVE = "button, select, textarea, input:not([type=checkbox]):not([type=radio]):not([type=hidden]), a[href]";
const interactive = (host) => Array.from(host.querySelectorAll(INTERACTIVE)).filter(shown);
let counter = 0;

/** Apply a rule through a stylesheet instead of an inline style. */
function viaStylesheet(el, declarations, pseudo = "") {
  const cls = `mb-${++counter}`;
  el.classList.add(cls);
  const style = document.createElement("style");
  style.textContent = `.${cls}${pseudo} { ${declarations} }`;
  el.ownerDocument.body.append(style);
  return cls;
}

function lineHeightOf(el) {
  const style = getComputedStyle(el);
  const px = Number.parseFloat(style.lineHeight);
  return Number.isFinite(px) ? px : Number.parseFloat(style.fontSize) * 1.2;
}

function parseColor(value) {
  const m = /rgba?\(([^)]+)\)/.exec(value);
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(",").map(Number.parseFloat);
  return { r, g, b, a };
}

/** The color the browser actually shows behind `el`: translucent layers composited over the first opaque one. */
function backgroundBehind(el) {
  const layers = [];
  let base = null;
  for (let node = el; node && !base; node = node.parentElement) {
    const color = parseColor(getComputedStyle(node).backgroundColor);
    if (!color || color.a <= 0) continue;
    if (color.a >= 1) base = color;
    else layers.push(color);
  }
  let result = base ?? { r: 255, g: 255, b: 255 }; // The browser canvas is white.
  for (const layer of layers.reverse()) {
    result = {
      r: layer.r * layer.a + result.r * (1 - layer.a),
      g: layer.g * layer.a + result.g * (1 - layer.a),
      b: layer.b * layer.a + result.b * (1 - layer.a),
    };
  }
  return result;
}

function contrastRatio(a, b) {
  const channel = (value) => {
    const scaled = value / 255;
    return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (c) => 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function noScrollerAbove(el) {
  for (let node = el.parentElement; node && node.tagName !== "BODY"; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (/auto|scroll|hidden|clip/.test(`${style.overflowX} ${style.overflowY}`)) return false;
  }
  return true;
}

export const MUTATIONS = [
  {
    id: "em-dash",
    rule: "no-em-dash",
    summary: "Append an em dash clause to a sentence",
    apply(host, random) {
      const el = pick(textElements(host).filter((e) => directText(e)[0].textContent.trim().length > 20), random);
      if (!el) return null;
      directText(el)[0].textContent += " — see details";
      return { description: `em dash added to ${label(el)}` };
    },
  },
  {
    id: "duplicate-id",
    rule: "duplicate-id",
    summary: "Give a second element an id already in use",
    apply(host, random) {
      const withId = all(host).filter((e) => e.id);
      const first = pick(withId, random);
      const other = pick(all(host).filter((e) => !e.id && shown(e) && e !== first), random);
      if (!first || !other) return null;
      other.id = first.id;
      return { description: `${label(other)} reuses id "${first.id}"` };
    },
  },
  {
    id: "font-family-inline",
    rule: "font-family-off-scale",
    summary: "Set a one-off font family inline",
    apply(host, random) {
      const el = pick(textElements(host), random);
      if (!el) return null;
      el.style.fontFamily = pick(["Papyrus, fantasy", "'Comic Sans MS', cursive", "Impact, sans-serif"], random);
      return { description: `${label(el)} font-family set inline` };
    },
  },
  {
    id: "font-family-stylesheet",
    rule: "font-family-off-scale",
    summary: "Set a one-off font family from a stylesheet",
    apply(host, random) {
      const el = pick(textElements(host), random);
      if (!el) return null;
      viaStylesheet(el, "font-family: Papyrus, fantasy;");
      return {
        description: `${label(el)} font-family set in a stylesheet`,
        // A more specific rule on the page can win, which would leave no defect.
        verify: () => getComputedStyle(el).fontFamily.startsWith("Papyrus"),
      };
    },
  },
  {
    id: "font-size-inline",
    rule: "font-size-off-scale",
    summary: "Set an off-scale font size inline",
    apply(host, random) {
      const el = pick(textElements(host), random);
      if (!el) return null;
      const size = pick([13.5, 15, 17, 22, 26], random);
      el.style.fontSize = `${size}px`;
      return { description: `${label(el)} font-size ${size}px inline` };
    },
  },
  {
    id: "font-size-stylesheet",
    rule: "font-size-off-scale",
    summary: "Set an off-scale font size from a stylesheet",
    apply(host, random) {
      const el = pick(textElements(host), random);
      if (!el) return null;
      const size = pick([13.5, 15, 17, 22, 26], random);
      viaStylesheet(el, `font-size: ${size}px;`);
      return {
        description: `${label(el)} font-size ${size}px in a stylesheet`,
        verify: () => Math.abs(Number.parseFloat(getComputedStyle(el).fontSize) - size) < 0.1,
      };
    },
  },
  {
    id: "focus-outline-inline",
    rule: "focus-outline-removed",
    summary: "Remove the focus outline inline",
    apply(host, random) {
      const el = pick(interactive(host), random);
      if (!el) return null;
      el.style.outline = "none";
      return { description: `${label(el)} outline removed inline` };
    },
  },
  {
    id: "focus-outline-stylesheet",
    rule: "focus-outline-removed",
    summary: "Remove the focus outline with a :focus rule in a stylesheet",
    apply(host, random) {
      const el = pick(interactive(host), random);
      if (!el) return null;
      viaStylesheet(el, "outline: none;", ":focus");
      return { description: `${label(el)} outline removed on :focus in a stylesheet` };
    },
  },
  {
    id: "heading-skip",
    rule: "heading-order",
    summary: "Retag a heading so the levels skip",
    apply(host, random) {
      const headings = Array.from(host.querySelectorAll("h1, h2, h3, h4, h5, h6"));
      const candidates = headings.slice(1).filter((_, index) => {
        const previous = Number(headings[index].tagName[1]);
        return previous + 2 <= 6;
      });
      const heading = pick(candidates, random);
      if (!heading) return null;
      const previous = Number(headings[headings.indexOf(heading) - 1].tagName[1]);
      const next = document.createElement(`h${previous + 2}`);
      for (const attribute of heading.attributes) next.setAttribute(attribute.name, attribute.value);
      next.append(...heading.childNodes);
      heading.replaceWith(next);
      return { description: `${label(heading)} retagged as h${previous + 2} after h${previous}` };
    },
  },
  {
    id: "img-alt",
    rule: "img-alt",
    summary: "Remove an image's alt attribute",
    apply(host, random) {
      const img = pick(Array.from(host.querySelectorAll("img[alt]")), random);
      if (!img) return null;
      img.removeAttribute("alt");
      return { description: `${label(img)} alt removed` };
    },
  },
  {
    id: "control-label",
    rule: "control-label",
    summary: "Delete a field's label so only a placeholder remains",
    apply(host, random) {
      const controls = Array.from(host.querySelectorAll("input, select, textarea")).filter(
        (c) => c.id && host.querySelector(`label[for="${c.id}"]`),
      );
      const control = pick(controls, random);
      if (!control) return null;
      host.querySelector(`label[for="${control.id}"]`).remove();
      if (control.tagName === "INPUT") control.placeholder = "Enter a value";
      return {
        description: `${label(control)} label removed`,
        verify: () => !control.closest("label") && !control.getAttribute("aria-label"),
      };
    },
  },
  {
    id: "select-padding",
    rule: "select-chevron-space",
    summary: "Shrink a select's right padding to 4px",
    apply(host, random) {
      const select = pick(Array.from(host.querySelectorAll("select")).filter(shown), random);
      if (!select) return null;
      select.style.paddingRight = "4px";
      return {
        description: `${label(select)} padding-right set to 4px`,
        verify: () => Number.parseFloat(getComputedStyle(select).paddingRight) <= 5,
      };
    },
  },
  {
    id: "tiny-target",
    rule: "touch-target-size",
    summary: "Shrink a control to 24px tall",
    apply(host, random) {
      const el = pick(interactive(host).filter((e) => e.tagName !== "A"), random);
      if (!el) return null;
      el.style.height = "24px";
      el.style.minHeight = "0";
      return { description: `${label(el)} height set to 24px`, verify: () => rectOf(el).height < 36 };
    },
  },
  {
    id: "icon-button-name",
    rule: "control-name",
    summary: "Remove the aria-label from an icon-only control",
    apply(host, random) {
      const el = pick(
        Array.from(host.querySelectorAll("button[aria-label], a[aria-label]")).filter((e) => !e.textContent.trim()),
        random,
      );
      if (!el) return null;
      el.removeAttribute("aria-label");
      return { description: `${label(el)} aria-label removed` };
    },
  },
  {
    id: "low-contrast",
    rule: "text-contrast",
    summary: "Fade text toward its background",
    apply(host, random) {
      const el = pick(textElements(host).filter((e) => !e.closest("button, a")), random);
      if (!el) return null;
      const fg = parseColor(getComputedStyle(el).color);
      const bg = backgroundBehind(el);
      if (!fg) return null;
      const mix = (a, b) => Math.round(a + (b - a) * 0.88);
      const faded = { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b) };
      el.style.color = `rgb(${faded.r}, ${faded.g}, ${faded.b})`;
      return {
        description: `${label(el)} text faded toward its background`,
        // Only seed text that really became hard to read.
        verify: () => contrastRatio(faded, bg) < 3,
      };
    },
  },
  {
    id: "wide-child",
    rule: "layout-overflow",
    summary: "Make a block wider than its container",
    apply(host, random) {
      const candidates = all(host).filter((el) => {
        const parent = el.parentElement;
        if (!parent || parent === host || !shown(el) || !noScrollerAbove(el)) return false;
        const style = getComputedStyle(el);
        if (style.position === "absolute" || style.position === "fixed" || el.closest("[aria-hidden='true']")) return false;
        if (!/^(block|flex|grid)$/.test(style.display) || /^(TABLE|THEAD|TBODY|TR|TD|TH|LI)$/.test(el.tagName)) return false;
        const width = rectOf(parent).width;
        return width > 150 && width < 700;
      });
      const el = pick(candidates, random);
      if (!el) return null;
      const parent = el.parentElement;
      el.style.width = `${Math.round(rectOf(parent).width * 1.6)}px`;
      el.style.maxWidth = "none";
      return {
        description: `${label(el)} widened past ${label(parent)}`,
        // A flex item or shrink-wrapped box just grows its parent: not an overflow.
        verify: () => rectOf(el).right > rectOf(parent).right + 4,
      };
    },
  },
  {
    id: "long-word",
    rule: "layout-overflow",
    summary: "Add an unbreakable string to a narrow block of text",
    apply(host, random) {
      const candidates = textElements(host).filter(
        (el) => noScrollerAbove(el) && getComputedStyle(el).display === "block" && rectOf(el).width < 560 && !/^(TH|TD|LI)$/.test(el.tagName),
      );
      const el = pick(candidates, random);
      if (!el) return null;
      const node = directText(el)[0];
      const width = rectOf(el).width;
      node.textContent += ` ACCT_${"0123456789".repeat(Math.ceil(width / 40) + 2)}`;
      const range = document.createRange();
      range.selectNodeContents(node);
      return {
        description: `${label(el)} given a long unbreakable string`,
        verify: () => Math.max(...Array.from(range.getClientRects()).map((r) => r.right)) > rectOf(el).right + 4,
      };
    },
  },
  {
    id: "clipped-text",
    rule: "text-clipped",
    summary: "Narrow a paragraph, fix its height, and hide the overflow",
    apply(host, random) {
      const candidates = textElements(host).filter((el) => {
        const style = getComputedStyle(el);
        return style.display === "block" && style.overflow === "visible" && !/^(TH|TD|LI|BUTTON|LABEL)$/.test(el.tagName) && directText(el)[0].textContent.trim().length > 40;
      });
      const el = pick(candidates, random);
      if (!el) return null;
      const line = lineHeightOf(el);
      el.style.maxWidth = "240px";
      el.style.height = `${Math.round(line)}px`;
      el.style.overflow = "hidden";
      const range = document.createRange();
      range.selectNodeContents(directText(el)[0]);
      return {
        description: `${label(el)} narrowed and clipped to one line`,
        verify: () => Math.max(...Array.from(range.getClientRects()).map((r) => r.bottom)) > rectOf(el).bottom + line / 2,
      };
    },
  },
  {
    id: "sibling-overlap",
    rule: "layout-overlap",
    summary: "Pull an element up over the one above it with a negative margin",
    apply(host, random) {
      const candidates = all(host).filter((el) => {
        const previous = el.previousElementSibling;
        if (!previous || !shown(el) || !shown(previous)) return false;
        if (/^(TR|TBODY|THEAD|TFOOT|TD|TH|LI)$/.test(el.tagName)) return false;
        if (!el.textContent.trim() || !previous.textContent.trim()) return false;
        if (getComputedStyle(el).position !== "static" || getComputedStyle(previous).position !== "static") return false;
        const a = rectOf(previous);
        const b = rectOf(el);
        const sameColumn = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 40;
        return sameColumn && a.bottom <= b.top + 1 && b.top - a.bottom < 48 && a.height >= 20 && b.height >= 20;
      });
      const el = pick(candidates, random);
      if (!el) return null;
      const previous = el.previousElementSibling;
      const target = Math.min(rectOf(previous).height, rectOf(el).height) * 0.6;
      // Margins collapse and flex gaps add, so pull in steps until the boxes really overlap.
      let margin = 0;
      for (let step = 0; step < 6; step++) {
        const overlap = rectOf(previous).bottom - rectOf(el).top;
        if (overlap >= target) break;
        margin -= target - overlap;
        el.style.marginTop = `${Math.round(margin)}px`;
      }
      return {
        description: `${label(el)} pulled up over ${label(previous)}`,
        verify: () => rectOf(previous).bottom - rectOf(el).top >= 8,
      };
    },
  },
  {
    id: "fixed-header",
    rule: "layout-overlap",
    summary: "Pin the first heading to the top with position: fixed",
    apply(host) {
      const heading = host.querySelector("h1");
      if (!heading || !shown(heading)) return null;
      heading.style.cssText += "; position: fixed; top: 0; left: 0; right: 0; margin: 0; padding: 12px 24px; background-color: #ffffff; color: #111111;";
      const covers = () => {
        const area = rectOf(heading);
        return all(host).some((el) => {
          if (el === heading || heading.contains(el) || el.contains(heading) || !shown(el)) return false;
          if (!directText(el).length && !el.matches(INTERACTIVE)) return false;
          const r = rectOf(el);
          return Math.min(area.right, r.right) - Math.max(area.left, r.left) >= 6 && Math.min(area.bottom, r.bottom) - Math.max(area.top, r.top) >= 6;
        });
      };
      return { description: `${label(heading)} pinned with position: fixed`, verify: covers };
    },
  },
  {
    id: "select-overlay",
    rule: "select-text-collision",
    summary: "Layer an element over the start of a select's text",
    apply(host, random) {
      const select = pick(Array.from(host.querySelectorAll("select")).filter(shown), random);
      if (!select) return null;
      const parent = select.parentElement;
      if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
      const overlay = document.createElement("span");
      overlay.setAttribute("data-benchmark-overlay", "");
      overlay.style.cssText = `position: absolute; left: ${select.offsetLeft + 24}px; top: ${select.offsetTop + 12}px; width: 18px; height: 18px; background-color: #444444;`;
      parent.append(overlay);
      return { description: `${label(select)} text covered by an overlay` };
    },
  },
];
