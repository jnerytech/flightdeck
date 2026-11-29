import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, screen } = await import("@testing-library/react");
const { useState } = await import("react");
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { Page } = await import("../../src/shared/layout/index.ts");
const { WorktreeChip } = await import("../../src/features/projects/ui.ts");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: { clear: "Clear the branch filter" },
  "pt-BR": { clear: "Limpar o filtro de branch" },
} as const;
const LONG = "fd/a-card-branch-with-a-name-that-has-no-break-point-at-all-4934-and-keeps-going";
const filter = {
  projectId: "p",
  hostId: "h",
  kind: "worktree",
  path: "/wt",
  branch: LONG,
} as never;

/** A screen with its page title and the chip, which goes when cleared, as the Board and the Sessions list do. */
function Screen(props: Readonly<{ t: never }>) {
  const [on, setOn] = useState(true);
  return (
    <Page title="Board">
      {on && <WorktreeChip filter={filter} t={props.t} onClear={() => setOn(false)} />}
    </Page>
  );
}

function opened(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  render(
    <TContext.Provider value={store.i18n.t}>
      <Screen t={store.i18n.t as never} />
    </TContext.Provider>,
  );
}

describe("a long branch name stays inside the branch chip (#4934)", () => {
  test("the chip's stylesheet lets its text shrink and break, and keeps the clear button", () => {
    const css = readFileSync(join(import.meta.dir, "../../src/styles/projects.css"), "utf8");
    const rule = /@utility filter-chip \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect({
      shrinks: /min-width:\s*0/.test(rule),
      breaks: /overflow-wrap:\s*anywhere/.test(rule),
      keepsButton: /flex-shrink:\s*0/.test(rule),
    }).toEqual({ shrinks: true, breaks: true, keepsButton: true });
  });
});

describe("clearing the branch chip keeps the keyboard focus on the screen (#4935)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: the focus goes to the page title, not to the body`, async () => {
      opened(lang);
      const button = screen.queryByRole("button", { name: WORDS[lang].clear }) as HTMLElement;
      expect(button).not.toBeNull();
      button.focus();
      await act(async () => {
        fireEvent.click(button);
      });
      const title = () => document.querySelector("[data-slot=page-title]");
      const held = await settleMaybe(() => document.activeElement === title());
      expect(held, `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });
  }
});
