/**
 * What the layout guards measure (issue #5299): the windows they run at, the key regions and floating
 * boxes that must keep their room, and the selectors and limits of the spacing and narrow-window
 * rules. The page function that reads them is `layoutFindings` in `layout-guards.ts`.
 */
import type { GapRule, RegionRule, ResponsiveRules, Rule, SpacingRules } from "./layout-guards.ts";

/**
 * The windows the geometry is checked at: the smallest the app allows (the floor in
 * `tauri.conf.json`), the old 720 px floor, the usual one, a big one.
 */
export const GUARD_SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 360, height: 480 },
  { width: 720, height: 480 },
  { width: 1280, height: 800 },
  { width: 1920, height: 1080 },
];

/** The contract: these regions have room on screen at 1280x800 (a collapsed one hid the hosts, a clipped one the approval). */
export const KEY_REGIONS: RegionRule[] = [
  { slot: "sidebar-hosts", minHeight: 24 },
  { slot: "approval-card", minHeight: 60 },
  { slot: "board-columns", minHeight: 120 },
  { slot: "form-actions", minHeight: 28 },
];

/** The floating boxes of the bottom-right corner keep clear of each other and of the status bar (#581). */
export const GAPS: GapRule[] = [
  { above: "[data-sonner-toast]", below: '[data-slot="status-bar"]', min: 8 },
  { above: "[data-sonner-toast]", below: '[data-slot="update-card"]', min: 8 },
  { above: '[data-slot="update-card"]', below: '[data-slot="status-bar"]', min: 8 },
];

/** The boxes the gap rules measure, as one selector: `waitForStable` waits for them to hold still (#655). */
export const GAP_BOXES = [...new Set(GAPS.flatMap((rule) => [rule.above, rule.below]))].join(", ");

/** The sidebar scrolls as one area between its fixed header and footer (#567). */
export const SINGLE_SCROLL = ["sidebar"];

/**
 * The area that holds a screen (#785). A Page scrolls by itself, so the area around it must not
 * scroll on either axis: any overflow of the page would show a second bar beside its own.
 */
export const PAGE_AREA = "area-screen";

/** The windows the one-scroll rule is checked at: the usual one and a short one (#567). */
export const SCROLL_SIZES: ReadonlyArray<{ width: number; height: number }> = [
  { width: 1280, height: 800 },
  { width: 1280, height: 600 },
];

/** The narrow-window rules: heuristic, judged against apps/desktop/responsive-baseline.json. */
export const RESPONSIVE_RULES: Rule[] = [
  "overflow-x",
  "nested-scroll",
  "header-clipped",
  "sheet-actions",
  "reason-over",
];

export const RESPONSIVE: ResponsiveRules = {
  header: '[data-slot="page-header"]',
  title: '[data-slot="page-title"]',
  // The app's tab rows (TabBar), not an in-page tab list (#677).
  tabs: '.tab-strip[role="tablist"]',
};

/** The spacing guard's rules (#588): heuristic, judged against a baseline that only goes down. */
export const SPACING_RULES: readonly Rule[] = [
  "block-gap",
  "card-gap",
  "card-padding",
  "text-spill",
  "chip-gap",
];

/** What the spacing guard measures on every print (#588). */
export const SPACING: SpacingRules = {
  blocks: '[data-slot="page-body"]',
  blockMin: 8,
  card: '[data-slot="card"]',
  cardMin: 8,
  padMin: 8,
  chip: '[data-slot="badge"]',
  chipMin: 4,
};

/** Bars that never grow: the tab bar is one row. */
export const BARS = [{ selector: ".tab-bar", maxHeight: 48 }];
