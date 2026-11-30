/**
 * Waiting for a settled page and reading a pinned timeline (issue #5299): what the e2e journeys and
 * `demo:shots` run before and around `layoutFindings`. `waitForStable` and `pinnedProblem` run inside
 * the page, so they stay self-contained.
 */
import type { Finding } from "./layout-guards.ts";

export interface Settled {
  /** The layout held still for the asked number of frames before the time ran out. */
  stable: boolean;
  frames: number;
}

/**
 * Runs inside the page (`page.evaluate(waitForStable, options)`): resolves when the fonts are
 * loaded and the page's height has not changed for `frames` frames in a row, or after `maxMs`.
 * It replaces the fixed waits that guards used to take a layout that settles late (issue #192).
 * `boxes` (a selector, such as `GAP_BOXES`) also waits for those boxes to hold still: a toast
 * sliding in moves no scroll height, and a gap read mid-slide was 7 px for 12 (issue #655).
 */
export async function waitForStable(
  options: { frames?: number; maxMs?: number; boxes?: string } = {},
): Promise<Settled> {
  const wanted = options.frames ?? 3;
  const until = Date.now() + (options.maxMs ?? 5000);
  await document.fonts?.ready;
  const boxes = () =>
    options.boxes
      ? [...document.querySelectorAll(options.boxes)].map((el) => {
          const box = el.getBoundingClientRect();
          return `${box.left},${box.top},${box.right},${box.bottom}`;
        })
      : [];
  const height = () =>
    [document.documentElement.scrollHeight + document.body.scrollHeight, ...boxes()].join(" ");
  let last = height();
  let still = 0;
  while (Date.now() < until) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    const now = height();
    still = now === last ? still + 1 : 0;
    last = now;
    if (still >= wanted) return { stable: true, frames: still };
  }
  return { stable: false, frames: still };
}

/**
 * The findings of one measure, with a gap finding measured again (#747). A toast that comes
 * after `waitForStable` returned is read mid-slide (7 px for 8, 0 for 8): the same commit passed on
 * rerun. A gap that is still there after the boxes hold still, `tries` times, is a real one.
 */
export async function confirmGaps(
  measure: () => Promise<Finding[]>,
  settle: () => Promise<unknown>,
  tries = 3,
): Promise<Finding[]> {
  let found = await measure();
  for (let n = 0; n < tries && found.some((finding) => finding.rule === "gap"); n++) {
    await settle(); // NOSONAR: the boxes settle before each new measure
    found = await measure(); // NOSONAR: each measure follows the settle, and the loop stops at the first clean one
  }
  return found;
}

/**
 * Runs inside the page (`page.evaluate(pinnedProblem)`): what is wrong with where a session opened
 * (issue #173), or null. The conversation opens at its end with a pending request whole above the
 * composer; when that request is taller than the conversation's window, the view stops at the
 * request's top instead (issue #456), so the question comes first and nothing above it is cut.
 */
export function pinnedProblem(): string | null {
  const box = document.querySelector<HTMLElement>("[data-slot='timeline']");
  if (!box) return "no timeline";
  const card = box.querySelector<HTMLElement>("[data-request-id]")?.getBoundingClientRect();
  const edge = box.getBoundingClientRect();
  // A request taller than the window is shown from its top: the view stops there, short of the end.
  const atRequest =
    card && card.bottom - card.top > edge.bottom - edge.top && Math.abs(card.top - edge.top) <= 1;
  if (atRequest) return null;
  if (box.scrollTop + box.clientHeight < box.scrollHeight - 24) {
    return `the timeline is not at its end (${Math.round(box.scrollTop + box.clientHeight)} of ${box.scrollHeight})`;
  }
  if (card && (card.top < edge.top - 1 || card.bottom > edge.bottom + 1)) {
    return `the request card (${Math.round(card.top)}..${Math.round(card.bottom)}) is cut by the timeline (${Math.round(edge.top)}..${Math.round(edge.bottom)})`;
  }
  return null;
}
