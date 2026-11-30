import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import type { KnowledgeEntry } from "@flightdeck/protocol";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { KnowledgePanel } = await import("../../src/features/knowledge/knowledge-panel.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * A title, a path or a folder with no space or dash has nowhere to break: on a 360 px window it would
 * run past its box. happy-dom has no layout, so the tests read the classes that let the text break
 * (`wrap-anywhere` shrinks the minimum width too; `break-words` needs `min-w-0` on a flex item).
 */
const LONG = "a".repeat(90);
const BREAKS = /\b(?:wrap-anywhere|break-all)\b|overflow-wrap:anywhere/;
const contained = (el: Element | undefined) => {
  const classes = el?.getAttribute("class") ?? "";
  return BREAKS.test(classes) || (/\bbreak-words\b/.test(classes) && /\bmin-w-0\b/.test(classes));
};
/** The innermost element that holds the text itself. */
const holder = (text: string) =>
  Array.from(document.querySelectorAll("*"))
    .filter((el) => el.textContent?.includes(text))
    .filter((el) => !Array.from(el.children).some((c) => c.textContent?.includes(text)))
    .at(0);

const doc = (over: Partial<KnowledgeEntry>): KnowledgeEntry => ({
  path: `docs/${LONG}.md`,
  title: LONG,
  type: "adr",
  status: "valid",
  supersedes: null,
  bytes: 1200,
  changedAt: "2026-11-05T10:00:00.000Z",
  problems: [],
  warnings: [`references_obsolete:${LONG}/old.md`],
  hash: "h",
  ...over,
});

for (const lang of ["en", "pt-BR"] as const) {
  describe(`Project knowledge: a long unbroken text breaks inside its box (${lang})`, () => {
    test("the document's title, its path line, its warning and the feed's folder break (#5289)", async () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      store.hostCommand = (async (_host: string, type: string) => {
        if (type === "knowledge.list") return { truncated: false, entries: [doc({})] };
        if (type === "knowledge.feed") {
          return { on: false, own: false, offBy: `/work/${LONG}`, trusted: true };
        }
        return null;
      }) as never;
      render(<KnowledgePanel store={store} hostId="h1" path="/work/api" feed />);
      await settle(
        () => holder(`docs/${LONG}.md`) !== undefined && holder(`/work/${LONG}`) !== undefined,
      );
      const title = Array.from(document.querySelectorAll("span")).find(
        (s) => s.textContent === LONG,
      );
      expect({
        title: contained(title),
        path: contained(holder(`docs/${LONG}.md`)),
        warning: contained(holder(`${LONG}/old.md`)),
        feed: contained(holder(`/work/${LONG}`)),
      }).toEqual({ title: true, path: true, warning: true, feed: true });
    });

    test("the note that names the document breaks too (#5289)", async () => {
      const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
      store.i18n.start();
      store.hostCommand = (async (_host: string, type: string) =>
        type === "knowledge.list"
          ? { truncated: false, entries: [doc({ warnings: [] })] }
          : null) as never;
      store.hostRequest = (async () => ({ ok: true, data: doc({ status: "obsolete" }) })) as never;
      render(<KnowledgePanel store={store} hostId="h1" path="/work/api" status />);
      await settle(() => document.querySelector("select") !== null);
      fireEvent.change(document.querySelector("select") as Element, {
        target: { value: "obsolete" },
      });
      fireEvent.click(screen.getByRole("button", { name: new RegExp(LONG) }));
      await settle(() => document.querySelector('[data-slot="knowledge-note"] p') !== null);
      expect(contained(document.querySelector('[data-slot="knowledge-note"] p') ?? undefined)).toBe(
        true,
      );
    });
  });
}
