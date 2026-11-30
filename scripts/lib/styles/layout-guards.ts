/**
 * Layout guards (issue #192): one browser module for the e2e journeys and `demo:shots`. The page
 * function measures what is on screen and names each culprit by its `data-slot` path. What it
 * measures is in `layout-measures.ts`, the baseline of findings, so the heuristic rules start quiet
 * and only go down, in `layout-ratchet.ts`, and the wait for a settled page in `layout-settle.ts`
 * (issue #5299).
 */

export type Rule =
  | "sideways"
  | "clipped"
  | "collapsed"
  | "truncated"
  | "attention"
  | "growth"
  | "region-small"
  | "region-missing"
  | "gap"
  | "scroll-split"
  | "block-gap"
  | "card-gap"
  | "card-padding"
  | "text-spill"
  | "chip-gap"
  | "overflow-x"
  | "nested-scroll"
  | "header-clipped"
  | "sheet-actions"
  | "reason-over"
  | "small-target";

export interface Finding {
  rule: Rule;
  /** The culprit's nearest `data-slot` names, then its tag and class when it has none. */
  path: string;
  /** The path with no numbers, for the spacing and narrow rules (#641): their baseline counts by it. */
  group?: string;
  detail: string;
  /** How many px past its rule's limit (#637), for the spacing and narrow rules: bigger is worse. */
  excess?: number;
}

/** A region that must be on screen with at least this much room (a contract, not a heuristic). */
export interface RegionRule {
  slot: string;
  minHeight?: number;
  minWidth?: number;
  /** Absent from the page is a finding too. */
  required?: boolean;
}

/** Two floating boxes that share columns: every `above` box ends at least `min` px over every `below` one (#581). */
export interface GapRule {
  above: string;
  below: string;
  min: number;
}

/** The spacing guard (#588): what is measured, and the least room each must keep, in px. */
export interface SpacingRules {
  /** Containers whose direct children are a page's blocks. */
  blocks: string;
  blockMin: number;
  /** Cards: sibling cards keep `cardMin` apart, and their text `padMin` from their edges. */
  card: string;
  cardMin: number;
  padMin: number;
  /** Chips in a row keep `chipMin` apart. */
  chip: string;
  chipMin: number;
}

/** The narrow-window rules (#641): a page header, its title and the tab row, by selector. */
export interface ResponsiveRules {
  header: string;
  title: string;
  tabs: string;
}

export interface GuardOptions {
  regions?: RegionRule[];
  /** Bars that must not grow: a selector and the most they may be tall, in px. */
  bars?: Array<{ selector: string; maxHeight: number }>;
  gaps?: GapRule[];
  spacing?: SpacingRules;
  responsive?: ResponsiveRules;
  /** Regions (by `data-slot`) that scroll as one area: at most one element in each may scroll vertically. */
  single?: string[];
  /** The area (by `data-slot`) that holds a screen: around a Page it scrolls on neither axis (#785). */
  pageArea?: string;
}

/**
 * Runs inside the page (`page.evaluate(layoutFindings, options)`): it must stay self-contained.
 * Rules: the page scrolls sideways; an element is cut by an ancestor that clips on an axis no
 * ancestor scrolls; an element with content is under 8 px tall; text is cut to under 48 px with an
 * ellipsis; an alert is off screen; a bar grew; a key region is small or missing; a region that
 * scrolls as one holds more than one scroller; a floating box is too close to the one below it.
 */
export function layoutFindings(options: GuardOptions = {}): Finding[] {
  const found: Finding[] = [];
  const seen = new Set<string>();
  /** A numbered path and the same path with no numbers, which the count baselines key by (#641). */
  const groups = new Map<string, string>();
  /**
   * `excess` (#637): how many px past its rule's limit, for the spacing and narrow rules but
   * `nested-scroll`, whose hidden px grow with the demo's data (#703 review).
   */
  const add = (rule: Rule, path: string, detail: string, excess?: number) => {
    const key = `${rule}|${path}`;
    if (seen.has(key)) return;
    seen.add(key);
    const group = groups.get(path);
    found.push({
      rule,
      path,
      ...(group === undefined ? {} : { group }),
      detail,
      ...(excess === undefined ? {} : { excess: Math.round(excess) }),
    });
  };
  const slotOf = (el: Element) => (el as HTMLElement | SVGElement).dataset.slot;
  /** An element with no data-slot: its tag and first class. */
  const plainName = (el: Element) => {
    const first = String(el.getAttribute("class") ?? "")
      .split(/\s+/)
      .find(Boolean);
    return first ? `${el.tagName.toLowerCase()}.${first}` : el.tagName.toLowerCase();
  };
  /** `name[n]` when there is more than one: in page order for a slot, among its siblings otherwise. */
  const numbered = (name: string, at: Element, peers: Element[]) =>
    peers.length > 1 ? `${name}[${peers.indexOf(at) + 1}]` : name;
  /**
   * The data-slot names from the outside in (at most the last four), and the element's own name.
   * `withNumbers` (the spacing rules, #588) numbers a name the page holds more than once, so two
   * findings under the same names stay two: `grid > card[2]`, `session-tile[1] > span[2]`.
   */
  const pathOf = (el: Element, withNumbers = false): string => {
    const names: string[] = [];
    for (let at: Element | null = el; at && at !== document.body; at = at.parentElement) {
      const slot = slotOf(at);
      if (slot) {
        const peers = withNumbers
          ? [...document.querySelectorAll("[data-slot]")].filter((x) => slotOf(x) === slot)
          : [];
        names.unshift(numbered(slot, at, peers));
      } else if (at === el) {
        const name = plainName(at);
        const peers = withNumbers
          ? [...(at.parentElement?.children ?? [])].filter(
              (x) => !slotOf(x) && plainName(x) === name,
            )
          : [];
        names.unshift(numbered(name, at, peers));
      }
    }
    const path = names.slice(-4).join(" > ") || el.tagName.toLowerCase();
    if (withNumbers) groups.set(path, pathOf(el));
    return path;
  };
  const shown = (el: Element) => {
    const style = getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden";
  };
  /** Not on screen at all: it, or something around it, is `display: none`. */
  const hidden = (el: Element) => {
    for (let at: Element | null = el; at; at = at.parentElement) if (!shown(at)) return true;
    return false;
  };
  const rectOf = (el: Element) => el.getBoundingClientRect();
  const clips = (value: string) => value === "hidden" || value === "clip";
  const scrolls = (value: string) => value === "auto" || value === "scroll";
  const outsideX = (box: DOMRect, room: DOMRect) =>
    box.right > room.right + 2 || box.left < room.left - 2;
  const outsideY = (box: DOMRect, room: DOMRect) =>
    box.bottom > room.bottom + 2 || box.top < room.top - 2;

  // The rules are nested functions on purpose: this body runs in the page and stays self-contained.

  // 1. The page scrolls sideways: the widest element is the culprit.
  const checkSideways = () => {
    const root = document.documentElement;
    if (root.scrollWidth <= root.clientWidth) return;
    let widest: Element | null = null;
    let right = 0;
    for (const el of document.querySelectorAll("body *")) {
      const box = rectOf(el);
      if (box.width > 0 && box.right > right && !hidden(el)) {
        widest = el;
        right = box.right;
      }
    }
    add(
      "sideways",
      widest ? pathOf(widest) : "page",
      `scrollWidth ${root.scrollWidth} > ${root.clientWidth}; ends at ${Math.round(right)}`,
    );
  };

  const cutBy = (
    parent: CSSStyleDeclaration,
    box: DOMRect,
    room: DOMRect,
    xOpen: boolean,
    yOpen: boolean,
  ) => {
    if (xOpen && clips(parent.overflowX) && outsideX(box, room)) return "sideways";
    if (yOpen && clips(parent.overflowY) && outsideY(box, room)) return "vertically";
    return null;
  };

  // 2. Cut by an ancestor that clips on an axis no ancestor between them scrolls.
  const checkClipped = (el: Element, box: DOMRect) => {
    let xOpen = true;
    let yOpen = true;
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const parent = getComputedStyle(up);
      if (parent.position === "fixed") return;
      const room = rectOf(up);
      if (xOpen && scrolls(parent.overflowX)) xOpen = false;
      if (yOpen && scrolls(parent.overflowY)) yOpen = false;
      const how = cutBy(parent, box, room, xOpen, yOpen);
      if (how) {
        add("clipped", pathOf(el), `cut ${how} by ${pathOf(up)}`);
        return;
      }
    }
  };

  // 3. Content squeezed under 8 px tall (a screen-reader-only box is 1 px on purpose).
  const checkCollapsed = (el: Element, box: DOMRect, tiny: boolean) => {
    const hasContent = el.children.length > 0 || (el.textContent ?? "").trim() !== "";
    const squeezed = box.height < 8 && hasContent && box.width > 8;
    if ((!tiny || box.height < 8) && squeezed && !el.hasAttribute("aria-hidden")) {
      add("collapsed", pathOf(el), `${Math.round(box.height)} px tall`);
    }
  };

  // 4. Text cut with an ellipsis down to under 48 px.
  const checkTruncated = (el: Element, style: CSSStyleDeclaration) => {
    if (
      style.textOverflow === "ellipsis" &&
      el.scrollWidth > el.clientWidth + 1 &&
      el.clientWidth < 48
    ) {
      add("truncated", pathOf(el), `${el.clientWidth} px of ${el.scrollWidth}`);
    }
  };

  // 5. What asks for attention is on screen without scrolling.
  const checkAttention = () => {
    for (const el of document.querySelectorAll('[role="alert"], [data-attention]')) {
      if (hidden(el)) continue;
      const box = rectOf(el);
      if (
        box.bottom > window.innerHeight ||
        box.top < 0 ||
        box.right > window.innerWidth ||
        box.left < 0
      ) {
        add(
          "attention",
          pathOf(el),
          `box ${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}`,
        );
      }
    }
  };

  // 6. Bars that must not grow.
  const checkBars = () => {
    for (const bar of options.bars ?? []) {
      for (const el of document.querySelectorAll(bar.selector)) {
        const height = rectOf(el).height;
        if (!hidden(el) && height > bar.maxHeight) {
          add("growth", pathOf(el), `${Math.round(height)} px tall, at most ${bar.maxHeight}`);
        }
      }
    }
  };

  // 7. Key regions: a contract, so a small one is a finding and a required one must exist.
  const checkRegions = () => {
    for (const region of options.regions ?? []) {
      const el = document.querySelector(`[data-slot="${region.slot}"]`);
      if (!el || hidden(el)) {
        if (region.required) add("region-missing", region.slot, "not on the page");
        continue;
      }
      const box = rectOf(el);
      if (box.height < (region.minHeight ?? 0) || box.width < (region.minWidth ?? 0)) {
        add("region-small", pathOf(el), `${Math.round(box.width)} x ${Math.round(box.height)} px`);
      }
    }
  };

  // 8. A floating box ends at least `min` px over the one below it in the same columns (#581): a
  // box that overlaps it is a finding too.
  /** One floating box against the boxes below it that share its columns. */
  const gapsBelow = (el: Element, belows: Element[], min: number) => {
    const box = rectOf(el);
    for (const below of belows) {
      const under = rectOf(below);
      if (box.right <= under.left || box.left >= under.right) continue;
      const gap = under.top - box.bottom;
      // Half a pixel is rounding (a rem at a fractional zoom), not a gap that went away (#655).
      if (gap < min - 0.5) {
        add("gap", pathOf(el), `${Math.round(gap)} px above ${pathOf(below)}, at least ${min}`);
      }
    }
  };
  const checkGaps = () => {
    for (const rule of options.gaps ?? []) {
      const belows = [...document.querySelectorAll(rule.below)].filter((el) => !hidden(el));
      for (const el of document.querySelectorAll(rule.above)) {
        if (!hidden(el)) gapsBelow(el, belows, rule.min);
      }
    }
  };

  // 9. Regions that scroll as one (#567): two scrollers side by side in a narrow column read as
  // broken, so at most one element in each such region scrolls vertically.
  const checkSingleScroll = () => {
    for (const slot of options.single ?? []) {
      const region = document.querySelector(`[data-slot="${slot}"]`);
      if (!region || hidden(region)) continue;
      const scrollers = [region, ...region.querySelectorAll("*")].filter(
        (el) => !hidden(el) && scrolls(getComputedStyle(el).overflowY),
      );
      if (scrollers.length > 1) {
        const names = scrollers.map((el) => pathOf(el)).join(", ");
        add("scroll-split", pathOf(region), `${scrollers.length} scroll areas (${names})`);
      }
    }
    if (!options.pageArea) return;
    for (const area of document.querySelectorAll(`[data-slot="${options.pageArea}"]`)) {
      if (hidden(area) || !area.querySelector('[data-slot="page"]')) continue;
      const style = getComputedStyle(area);
      if (scrolls(style.overflowY) || scrolls(style.overflowX)) {
        add("scroll-split", pathOf(area), "scrolls around a page that scrolls by itself");
      }
    }
  };

  // 10. Spacing (#588), heuristic: blocks, cards and chips keep room between them, and text keeps
  // room in its card and inside its own box. A finding names the element and the px it has.
  const spacing = options.spacing;
  const nameOf = (el: Element) => pathOf(el, true).split(" > ").pop() ?? "";
  /** Whether this box itself is clipped away on purpose (the sr-only pattern). */
  const clippedAway = (el: Element) => {
    const style = getComputedStyle(el);
    const clip = style.getPropertyValue("clip").replaceAll("px", "");
    return (
      style.getPropertyValue("clip-path") === "inset(50%)" ||
      /^rect\(0[ ,]+0[ ,]+0[ ,]+0\)$/.test(clip)
    );
  };
  /** Each element's answer, since every rule asks for the same ancestors (#677). */
  const srOnlyOf = new WeakMap<Element, boolean>();
  /** Hidden for screen readers only (#641): it, or a box around it, is clipped away on purpose. */
  const srOnly = (el: Element): boolean => {
    if (el === document.body) return false;
    const known = srOnlyOf.get(el);
    if (known !== undefined) return known;
    const answer = clippedAway(el) || (el.parentElement !== null && srOnly(el.parentElement));
    srOnlyOf.set(el, answer);
    return answer;
  };
  /** On screen for a person: not hidden, and not hidden for screen readers only. */
  const seenBy = (el: Element) => !hidden(el) && !srOnly(el);
  const ownText = (el: Element) =>
    [...el.childNodes].some((n) => n.nodeType === 3 && (n.textContent ?? "").trim() !== "");
  /** The room between two boxes that share columns (stacked) or rows (side by side), or how far they overlap. */
  const apart = (a: DOMRect, b: DOMRect) => {
    const cols = a.left < b.right && b.left < a.right;
    const rows = a.top < b.bottom && b.top < a.bottom;
    if (cols && rows) {
      const over = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      return {
        px: -Math.min(over, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
        how: "over",
      };
    }
    if (cols) return { px: Math.max(b.top - a.bottom, a.top - b.bottom), how: "under" };
    if (rows) return { px: Math.max(b.left - a.right, a.left - b.right), how: "beside" };
    return null;
  };
  const checkPairs = (els: Element[], min: number, rule: Rule) => {
    const boxes = els
      .filter(seenBy)
      .map((el) => [el, rectOf(el)] as const)
      .filter(([, box]) => box.width > 0 && box.height > 0);
    boxes.forEach(([b, rb], j) => {
      for (const [a, ra] of boxes.slice(0, j)) {
        const room = apart(ra, rb);
        if (room && room.px < min) {
          add(
            rule,
            pathOf(b, true),
            `${Math.round(room.px)} px ${room.how} ${nameOf(a)}, at least ${min}`,
            min - room.px,
          );
        }
      }
    });
  };
  /** Siblings that match `selector`, grouped by their parent. */
  const siblingGroups = (selector: string) => {
    const groups = new Map<Element, Element[]>();
    for (const el of document.querySelectorAll(selector)) {
      const parent = el.parentElement;
      if (parent) groups.set(parent, [...(groups.get(parent) ?? []), el]);
    }
    return [...groups.values()];
  };
  const checkCardPadding = (card: Element, min: number) => {
    if (hidden(card)) return;
    const edge = rectOf(card);
    for (const el of card.querySelectorAll("*")) {
      if (!seenBy(el) || !ownText(el)) continue;
      const box = rectOf(el);
      if (box.width <= 0 || box.height <= 0) continue;
      // The text starts inside the element's own border and padding: a padded header flush with the card is fine.
      const style = getComputedStyle(el);
      const inner = (side: string) =>
        (Number.parseFloat(style.getPropertyValue(`padding-${side}`)) || 0) +
        (Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0);
      const left: [string, number] = ["left", box.left - edge.left + inner("left")];
      const others: Array<[string, number]> = [
        ["right", edge.right - box.right + inner("right")],
        ["top", box.top - edge.top + inner("top")],
        ["bottom", edge.bottom - box.bottom + inner("bottom")],
      ];
      const [side, px] = others.reduce((low, next) => (next[1] < low[1] ? next : low), left);
      if (px < min) {
        add(
          "card-padding",
          pathOf(el, true),
          `${Math.round(px)} px from the card's ${side} edge, at least ${min}`,
          min - px,
        );
      }
    }
  };
  const checkSpill = (el: Element, style: CSSStyleDeclaration) => {
    // Only text left to spill: a box that clips (an ellipsis) or scrolls is the other rules' business.
    if ((style.overflowX || "visible") !== "visible" || !ownText(el) || srOnly(el)) return;
    const past = el.scrollWidth - el.clientWidth;
    if (past > 1) add("text-spill", pathOf(el, true), `${past} px past its box`, past);
  };
  const checkSpacing = () => {
    if (!spacing) return;
    for (const body of document.querySelectorAll(spacing.blocks)) {
      if (!hidden(body)) checkPairs([...body.children], spacing.blockMin, "block-gap");
    }
    for (const cards of siblingGroups(spacing.card)) checkPairs(cards, spacing.cardMin, "card-gap");
    for (const card of document.querySelectorAll(spacing.card))
      checkCardPadding(card, spacing.padMin);
    for (const chips of siblingGroups(spacing.chip)) checkPairs(chips, spacing.chipMin, "chip-gap");
  };

  // 11. Narrow windows (#641), heuristic: nothing runs past the right edge, one scrollbar at a
  // time, and the page header clear of the tab row. A finding names the element and the px.
  const narrow = options.responsive;
  const root = document.documentElement;
  /** The nearest ancestor with a box of its own: a `display: contents` wrapper has none. */
  const boxParent = (el: Element) => {
    let up = el.parentElement;
    while (up && getComputedStyle(up).display === "contents") up = up.parentElement;
    return up;
  };
  /** How many px a box hides vertically, when it scrolls; 0 when it shows all it holds. */
  const hides = (el: Element) => {
    const extra = el.scrollHeight - el.clientHeight;
    return extra > 1 && scrolls(getComputedStyle(el).overflowY) ? extra : 0;
  };
  /** A box that can push the page sideways: not fixed, and no ancestor clips or scrolls it on x. */
  const canWiden = (el: Element) => {
    if (getComputedStyle(el).position === "fixed") return false;
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if ((getComputedStyle(up).overflowX || "visible") !== "visible") return false;
    }
    return true;
  };
  /** The page scrolls sideways by `extra` px: names the box that reaches furthest right. */
  const pageSideways = (shown: Element[], extra: number) => {
    let widest: Element | null = null;
    let right = 0;
    for (const el of shown.filter(canWiden)) {
      const box = rectOf(el);
      if (box.width > 0 && box.right > right) {
        widest = el;
        right = box.right;
      }
    }
    add(
      "overflow-x",
      widest ? pathOf(widest, true) : "page",
      `the page scrolls ${extra} px sideways; this ends at ${Math.round(right)}`,
      extra,
    );
  };
  /** The nearest ancestor that draws an edge (a border on its right) or clips: what out-of-flow text must end inside. */
  const edgeOf = (el: Element) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      const style = getComputedStyle(up);
      const border = Number.parseFloat(style.borderRightWidth || "0") || 0;
      if ((style.overflowX || "visible") !== "visible" || border > 0) return up;
    }
    return null;
  };
  /**
   * #1270: text out of the flow (a disabled button's hanging reason) past the right of the box
   * around it: the parent check skips it, and it shows outside a card or is cut by the window.
   */
  const checkOutOfFlow = (shown: Element[]) => {
    for (const el of shown) {
      if (getComputedStyle(el).position !== "absolute" || !el.textContent?.trim()) continue;
      const edge = edgeOf(el);
      if (!edge) continue;
      const box = rectOf(el);
      const room = rectOf(edge);
      if (box.width > 1 && room.width > 0 && box.right - room.right > 1) {
        add(
          "overflow-x",
          pathOf(el, true),
          `${Math.round(box.right - room.right)} px past the right of ${nameOf(edge)}`,
          box.right - room.right,
        );
      }
    }
  };
  const checkOverflowX = (shown: Element[]) => {
    const extra = root.scrollWidth - root.clientWidth;
    if (extra > 1) pageSideways(shown, extra);
    checkOutOfFlow(shown);
    // The outermost box past the right of a parent that neither clips nor scrolls (a table past its card).
    const past: Element[] = [];
    for (const el of shown) {
      if (past.some((outer) => outer.contains(el))) continue;
      const position = getComputedStyle(el).position;
      const parent = boxParent(el);
      if (position === "fixed" || position === "absolute" || !parent || parent === document.body) {
        continue;
      }
      if ((getComputedStyle(parent).overflowX || "visible") !== "visible") continue;
      const box = rectOf(el);
      const room = rectOf(parent);
      if (box.width > 0 && room.width > 0 && box.right - room.right > 1) {
        past.push(el);
        add(
          "overflow-x",
          pathOf(el, true),
          `${Math.round(box.right - room.right)} px past the right of ${nameOf(parent)}`,
          box.right - room.right,
        );
      }
    }
  };
  const checkNestedScroll = (shown: Element[]) => {
    const page = root.scrollHeight - root.clientHeight;
    for (const el of shown) {
      const inner = hides(el);
      if (!inner) continue;
      let outer = el.parentElement;
      while (outer && outer !== document.body && !hides(outer)) outer = outer.parentElement;
      if (outer && outer !== document.body) {
        add(
          "nested-scroll",
          pathOf(el, true),
          `hides ${inner} px, inside ${nameOf(outer)}, which hides ${hides(outer)}`,
        );
      } else if (page > 1) {
        add(
          "nested-scroll",
          pathOf(el, true),
          `hides ${inner} px, inside the page, which hides ${page}`,
        );
      }
    }
  };
  /** One header against the tab rows over it: it does not start under one, and its title is not cut. */
  const headerClipped = (
    header: Element,
    rows: ReturnType<typeof rectOf>[],
    titleSelector: string,
  ) => {
    const box = rectOf(header);
    const over = rows.filter(
      (row) => box.top >= row.top && box.left < row.right && row.left < box.right,
    );
    const under = Math.max(0, ...over.map((row) => row.bottom - box.top));
    if (under > 0.5) {
      add(
        "header-clipped",
        pathOf(header, true),
        `starts ${Math.round(under)} px under the tab row`,
        under,
      );
    }
    for (const title of header.querySelectorAll(titleSelector)) {
      if (!hidden(title) && title.scrollWidth - title.clientWidth > 1) {
        add(
          "header-clipped",
          pathOf(title, true),
          `cut: ${title.clientWidth} px of ${title.scrollWidth}`,
          title.scrollWidth - title.clientWidth,
        );
      }
    }
  };
  const checkHeader = (rules: ResponsiveRules) => {
    // Every app tab row (a split has one per pane): a header is checked against the ones over it.
    const rows = [...document.querySelectorAll(rules.tabs)].filter((el) => !hidden(el)).map(rectOf);
    for (const header of document.querySelectorAll(rules.header)) {
      if (!hidden(header)) headerClipped(header, rows, rules.title);
    }
  };
  /** The nearest ancestor that scrolls vertically: the box that moves an element into view. */
  const scrollerOf = (el: Element) => {
    let up = el.parentElement;
    while (up && up !== document.body && !scrolls(getComputedStyle(up).overflowY)) {
      up = up.parentElement;
    }
    return up;
  };
  /** A dialog that fills the window: below 640 px every dialog is a full-screen sheet (#641). */
  const isSheet = (el: Element) => {
    const box = rectOf(el);
    return (
      box.left <= 1 &&
      box.top <= 1 &&
      box.right >= window.innerWidth - 1 &&
      box.bottom >= window.innerHeight - 1
    );
  };
  /**
   * #1271: a sheet's form buttons rest on its bottom edge, and at the end of the sheet's scroll no
   * field the sheet scrolls is left under them. A field in a scroller of its own is that box's.
   */
  const checkSheetActions = (sheet: Element, actions: Element) => {
    const bar = rectOf(actions.parentElement ?? actions);
    const room = rectOf(sheet);
    const short = room.bottom - bar.bottom;
    if (short > 1) {
      add(
        "sheet-actions",
        pathOf(actions, true),
        `ends ${Math.round(short)} px above the sheet's bottom`,
        short,
      );
    }
    const left = Math.max(0, sheet.scrollHeight - sheet.clientHeight - sheet.scrollTop);
    for (const field of sheet.querySelectorAll("input, select, textarea")) {
      if (hidden(field) || actions.parentElement?.contains(field)) continue;
      if (scrollerOf(field) !== sheet) continue;
      const box = rectOf(field);
      const over =
        box.bottom - left > bar.top + 1 &&
        box.top - left < bar.bottom &&
        box.left < bar.right &&
        bar.left < box.right;
      if (over) add("sheet-actions", pathOf(field, true), `under ${pathOf(actions, true)}`);
    }
  };
  const checkSheets = () => {
    for (const sheet of document.querySelectorAll('[data-slot="dialog-content"]')) {
      if (hidden(sheet) || !isSheet(sheet)) continue;
      for (const actions of sheet.querySelectorAll('[data-slot="form-actions"]')) {
        if (!hidden(actions)) checkSheetActions(sheet, actions);
      }
    }
  };
  /** The boxes of an element's own text: its lines where the browser gives them, else its box. */
  const textBoxes = (el: Element) => {
    const lines: DOMRect[] = [];
    for (const node of el.childNodes) {
      if (node.nodeType !== 3 || !(node.textContent ?? "").trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects?.() ?? []) {
        if (line.width > 0 && line.height > 0) lines.push(line);
      }
    }
    return lines.length > 0 ? lines : [rectOf(el)];
  };
  /**
   * #1325: a disabled button's reason adds no height to its row (#38), so a reason that wraps, or
   * a row with text right under it, draws over that text. Only the reasons: a tooltip or a menu
   * floats over the page on purpose. Touching by 2 px or less covers nothing.
   */
  const checkReasons = (shown: Element[]) => {
    const texts = shown.filter((el) => ownText(el) && !el.closest(".action-reason"));
    /** Text in a layer that floats (a menu, a popover) and does not hold the reason: drawn over it. */
    const floatsOver = (el: Element, reason: Element) => {
      for (let up: Element | null = el; up && up !== document.body; up = up.parentElement) {
        const position = getComputedStyle(up).position;
        if ((position === "fixed" || position === "absolute") && !up.contains(reason)) return true;
      }
      return false;
    };
    /** The outermost floating layer (a dialog, a sheet) that holds the reason: it floats with it. */
    const layerOf = (reason: Element) => {
      let layer: Element | null = null;
      for (let up = reason.parentElement; up && up !== document.body; up = up.parentElement) {
        const position = getComputedStyle(up).position;
        if (position === "fixed" || position === "absolute") layer = up;
      }
      return layer;
    };
    /** The part of a box a person sees: what a scrolling or clipping box around it cuts off covers nothing (#4287). */
    const visiblePart = (el: Element) => {
      const whole = rectOf(el);
      const part = { left: whole.left, top: whole.top, right: whole.right, bottom: whole.bottom };
      const own = getComputedStyle(el).position;
      // A fixed box floats over the page. An absolute one is cut only from its containing block up.
      if (own === "fixed") return part;
      let reached = own !== "absolute";
      for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
        const style = getComputedStyle(up);
        if (style.position !== "static" && style.position !== "") reached = true;
        const room = rectOf(up);
        if (reached && (clips(style.overflowX) || scrolls(style.overflowX))) {
          part.left = Math.max(part.left, room.left);
          part.right = Math.min(part.right, room.right);
        }
        if (reached && (clips(style.overflowY) || scrolls(style.overflowY))) {
          part.top = Math.max(part.top, room.top);
          part.bottom = Math.min(part.bottom, room.bottom);
        }
        // A fixed layer is not cut by the boxes of the page under it.
        if (style.position === "fixed") break;
      }
      return part;
    };
    for (const reason of shown.filter((el) => el.classList.contains("action-reason"))) {
      const box = visiblePart(reason);
      if (box.right - box.left <= 0 || box.bottom - box.top <= 0) continue;
      // A reason in a dialog is drawn over the page behind it with the dialog: only the dialog's text counts.
      const layer = layerOf(reason);
      for (const other of texts) {
        if (other.contains(reason) || floatsOver(other, reason)) continue;
        if (layer && !layer.contains(other)) continue;
        const over = textBoxes(other).find(
          (line) =>
            Math.min(box.right, line.right) - Math.max(box.left, line.left) > 2 &&
            Math.min(box.bottom, line.bottom) - Math.max(box.top, line.top) > 2,
        );
        if (!over) continue;
        const wide = Math.round(Math.min(box.right, over.right) - Math.max(box.left, over.left));
        const tall = Math.round(Math.min(box.bottom, over.bottom) - Math.max(box.top, over.top));
        add(
          "reason-over",
          pathOf(reason, true),
          `over ${pathOf(other, true)}, ${wide}x${tall} px`,
          Math.min(wide, tall),
        );
        break;
      }
    }
  };
  /**
   * A checkbox, a radio and a switch are a target of at least 24 px each way (WCAG 2.5.8, #5411 to
   * #5414). A contract, not a heuristic: the base rule in `targets.css` gives them the floor, so
   * one under it is a control that opted out. What a person cannot see or reach is not judged: a
   * hidden box, an `aria-hidden` one (the bubble input of a switch in a form), a screen-reader-only one.
   */
  const checkTargets = () => {
    const least = 24;
    const controls = document.querySelectorAll(
      'input[type="checkbox"], input[type="radio"], [role="switch"]',
    );
    for (const el of controls) {
      if (!seenBy(el) || el.closest('[aria-hidden="true"]')) continue;
      const box = rectOf(el);
      if (box.width >= least && box.height >= least) continue;
      add(
        "small-target",
        pathOf(el, true),
        `${Math.round(box.width)} x ${Math.round(box.height)} px, at least ${least} x ${least}`,
        Math.max(least - box.width, least - box.height),
      );
    }
  };
  const checkNarrow = () => {
    if (!narrow) return;
    const shown = [...document.querySelectorAll("body *")].filter(seenBy);
    checkOverflowX(shown);
    checkNestedScroll(shown);
    checkHeader(narrow);
    checkSheets();
    checkReasons(shown);
  };

  checkSideways();
  for (const el of document.querySelectorAll("body *")) {
    if (hidden(el)) continue;
    const style = getComputedStyle(el);
    const box = rectOf(el);
    const tiny = box.width <= 2 || box.height <= 2;
    if (style.position !== "fixed" && box.width > 0 && box.height > 0) checkClipped(el, box);
    checkCollapsed(el, box, tiny);
    checkTruncated(el, style);
    if (spacing) checkSpill(el, style);
  }
  checkAttention();
  checkBars();
  checkRegions();
  checkGaps();
  checkSingleScroll();
  checkSpacing();
  checkTargets();
  checkNarrow();
  return found;
}
