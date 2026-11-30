import { type RefObject, useEffect, useRef } from "react";

/** How long a page that is still loading may take to show its heading before the focus gives up. */
const WAIT_MS = 2000;

/** The focus is lost: on the page body, or on something the step removed. */
export const focusLost = () => {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
};

/** The focus is lost, or sits on a button that has turned itself off: Chrome drops that focus onto the body, happy-dom keeps it. */
export const focusGone = () => {
  const active = document.activeElement;
  return focusLost() || (active instanceof HTMLButtonElement && active.disabled);
};

/** The focus is lost, or sits in an overlay that is closing to open the page: a panel's row, its Settings button (#4888). */
export const freeForPage = () => {
  const active = document.activeElement;
  return focusLost() || active?.closest('[data-state="closed"]') != null;
};

/**
 * A control that leaves the page when it is pressed (Try again, a one-time suggestion) takes the focus
 * with it, and the next Tab starts at the top of the app. This puts the focus on the title of the page
 * that holds the control, a stop that is never in the Tab order (#1546). Call it from the press, while
 * the control still holds the focus; a focus that is elsewhere is left alone.
 */
export function focusPageTitle(from: Element | null = document.activeElement) {
  if (from !== document.activeElement) return;
  from?.closest("[data-slot=page]")?.querySelector<HTMLElement>("[data-slot=page-title]")?.focus();
}

/**
 * A step that opens a page (Test and add, Add project, opening a card) removes the control that had
 * the focus, so the browser leaves it on the page body: a screen reader says nothing about the new
 * page and the next Tab starts at the top of the app (#1546). When `navKey` changes and the focus was
 * lost, it goes to the new page's heading, once the page shows one. A focus the person already has on
 * something outside the page, or that stays, is left alone, and so is the first page the app shows.
 *
 * The browser may refuse the focus: while the dialog that gave the command is still closing, the page
 * behind it takes none, and the focus stays on the body once the dialog goes (#1580). So it is tried
 * again as the document changes, for a short while, until the heading really holds it. A control of the
 * page that holds the focus (the card that opened the page) may leave with the old screen a moment
 * later, so it is waited for too (#4936).
 */
export function usePageFocus(navKey: unknown, content: RefObject<HTMLElement | null>) {
  const first = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per navigation
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const root = content.current;
    if (!root) return;
    const heading = () => root.querySelector<HTMLElement>("[data-slot=page-title]");
    /** The element the focus sits on while this page may still take it away: the heading this hook focused, or a control of the page. */
    let given: HTMLElement | null = null;
    /** True when there is nothing more to do: the focus is elsewhere to stay. False while `given` may still be swapped out, or the heading is yet to come. */
    const take = () => {
      if (!freeForPage()) {
        // A control of the page that is still on screen (the card that opened this page) leaves with the
        // old screen a moment later, and the focus with it (#4936): wait for it to go.
        const active = document.activeElement;
        given = active instanceof HTMLElement && root.contains(active) ? active : null;
        return given === null;
      }
      const found = heading();
      found?.focus();
      given = found !== null && document.activeElement === found ? found : null;
      return false;
    };
    if (take()) return;
    // The page is still loading, or the browser refused the focus: try again as the page changes.
    // A heading this hook focused is watched until it is removed, not for the person's own focus: a
    // header that is measured after it mounts swaps for its narrow form and takes the focused title
    // with it (#4899). So is a control of the page that holds the focus, as the screen it belongs to
    // is replaced (#4936). A dialog sits outside the page, so the whole document is watched.
    const watch = new MutationObserver(() => {
      if (given?.isConnected) return;
      given = null;
      if (take()) watch.disconnect();
    });
    watch.observe(document.body, { childList: true, subtree: true });
    const stop = setTimeout(() => watch.disconnect(), WAIT_MS);
    return () => {
      clearTimeout(stop);
      watch.disconnect();
    };
  }, [navKey]);
}
