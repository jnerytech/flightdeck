import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeAssistant } from "../fixtures.ts";
import { settle, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { CardReview } = await import("../../src/features/review/card-review.tsx");
const { AssistantController } = await import("../../src/features/assistant/domain/assistant.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { translator } = await import("../../src/i18n/index.ts");
const { TooltipProvider } = await import("../../src/components/ui/tooltip.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

/**
 * The Merge and archive dialog is opened from state, so it has no Trigger to give the focus back to:
 * closing it by Esc, Cancel or a refused merge left the focus on the page body (#4983).
 */
const WORDS = {
  en: { merge: "Merge and archive", cancel: "Cancel" },
  "pt-BR": { merge: "Merge e arquivar", cancel: "Cancelar" },
} as const;

type Lang = keyof typeof WORDS;

function renderReview(lang: Lang, answer: "ok" | "refused") {
  const items = new Map<string, string>();
  const controller = new AssistantController({
    storage: { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) },
    api: fakeAssistant({ supported: false }).assistant,
    hosts: () => [{ id: "h1", online: true, assistant: true }],
    secrets: () => [],
    language: () => lang,
    request: async () => ({ ok: true, data: {} }) as never,
  });
  const store = {
    assistant: controller,
    hostRequest: async (_host: string, type: string) =>
      type === "card.mergeLocal" && answer === "refused"
        ? { ok: false, code: "internal", message: "main has local changes" }
        : { ok: true, data: {} },
    success: () => {},
    router: { push: () => {} },
  };
  render(
    <TContext.Provider value={translator(lang)}>
      <TooltipProvider>
        <CardReview
          store={store as never}
          hostId="h1"
          card={{ id: "c1", prUrl: null, title: "Add the login" } as never}
          changes={{ base: "main", position: { ahead: 1, behind: 0 } } as never}
          refresh={async () => {}}
        />
      </TooltipProvider>
    </TContext.Provider>,
  );
}

const opener = (lang: Lang) =>
  screen.queryByRole("button", { name: WORDS[lang].merge }) as HTMLButtonElement | null;

async function openDialog(lang: Lang) {
  const button = opener(lang);
  expect(button).not.toBeNull();
  await act(async () => {
    button?.focus();
    fireEvent.click(button as HTMLElement);
  });
  await settle(() => screen.queryByRole("alertdialog") !== null);
}

const focusIsOnOpener = (lang: Lang) => document.activeElement === opener(lang);

for (const lang of ["en", "pt-BR"] as const) {
  const w = WORDS[lang];
  describe(`card review: the Merge dialog gives the focus back (${lang}, #4983)`, () => {
    test("Cancel returns it to the Merge button", async () => {
      renderReview(lang, "ok");
      await openDialog(lang);
      const dialog = screen.queryByRole("alertdialog") as HTMLElement;
      await act(async () => {
        fireEvent.click(within(dialog).queryByRole("button", { name: w.cancel }) as HTMLElement);
      });
      await settle(() => screen.queryByRole("alertdialog") === null);
      await uiIdle();
      expect(focusIsOnOpener(lang)).toBe(true);
    });

    test("Esc returns it to the Merge button", async () => {
      renderReview(lang, "ok");
      await openDialog(lang);
      await act(async () => {
        fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      });
      await settle(() => screen.queryByRole("alertdialog") === null);
      await uiIdle();
      expect(focusIsOnOpener(lang)).toBe(true);
    });

    test("a merge the host refuses leaves the focus on the Merge button beside the alert", async () => {
      renderReview(lang, "refused");
      await openDialog(lang);
      const dialog = screen.queryByRole("alertdialog") as HTMLElement;
      await act(async () => {
        fireEvent.click(within(dialog).queryByRole("button", { name: w.merge }) as HTMLElement);
      });
      await settle(() => screen.queryByRole("alert") !== null);
      await uiIdle();
      await uiIdle();
      expect(focusIsOnOpener(lang)).toBe(true);
    });
  });
}
