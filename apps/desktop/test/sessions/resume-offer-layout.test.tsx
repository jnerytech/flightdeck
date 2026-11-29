import { afterEach, describe, expect, test } from "bun:test";
import type { InterruptedSession } from "@flightdeck/protocol";
import { liveScreen, registerDom } from "../dom.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { ResumeOfferDialog } = await import("../../src/features/sessions/resume-offer-dialog.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");

/**
 * Issue #4865: next to a name of about 100 characters the "ran N min" note shrank to one word per
 * line. The name wraps; the note and the "Resumed" tag keep their text on one line.
 */
afterEach(() => cleanup());

const LONG =
  "Rework the billing export so every customer invoice lists its taxes, discounts and the exact payment gateway reference on one page";

const session = (sessionId: string, name: string): InterruptedSession => ({
  sessionId,
  name,
  cwd: "/work/web",
  persona: null,
  interruptedAt: "2026-11-29T10:00:00.000Z",
  ranMs: 120_000,
  lastRequest: null,
});

function open(lang: "en" | "pt-BR") {
  const store = { sessions: { resumeInterrupted: () => Promise.resolve({}) } };
  render(
    <TContext.Provider value={translator(lang)}>
      <ResumeOfferDialog
        // biome-ignore lint/suspicious/noExplicitAny: the dialog uses only the calls above
        store={store as any}
        hostId="h1"
        hostName="alfa"
        sessions={[session("a", LONG)]}
        resumed={["a"]}
      />
    </TContext.Provider>,
  );
}

/** Whether the element keeps its text on one line however narrow the row gets. */
const keepsOneLine = (el: HTMLElement | null) =>
  ["shrink-0", "whitespace-nowrap"].every((name) => el?.classList.contains(name) === true);

describe("the Resume offer next to a long session name (#4865)", () => {
  test.each([
    ["en", /^ran 2 min$/, /^Resumed$/],
    ["pt-BR", /^rodou 2 min$/, /^Retomada$/],
  ] as const)("the note and the Resumed tag keep one line in %s", (lang, note, tag) => {
    open(lang);
    expect(screen.queryByText(note)).not.toBeNull();
    expect(screen.queryByText(tag)).not.toBeNull();
    expect(keepsOneLine(screen.queryByText(note))).toBe(true);
    expect(keepsOneLine(screen.queryByText(tag))).toBe(true);
  });

  test("the name can shrink and breaks inside an unbroken word, so it never pushes the note out", () => {
    open("en");
    const name = screen.queryByText(LONG);
    expect(name).not.toBeNull();
    expect(["min-w-0", "break-words"].every((c) => name?.classList.contains(c) === true)).toBe(
      true,
    );
  });
});
