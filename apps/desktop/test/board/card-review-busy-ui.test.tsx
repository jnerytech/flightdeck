import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeAssistant } from "../fixtures.ts";
import { settle, settleMaybe, stays, uiIdle } from "../wait.ts";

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

// Issue #5252: from the confirmed merge until the host answers, Merge and Update from the base are
// busy and off, so a second press sends nothing and a reader hears the wait.
const WORDS = {
  en: { merge: "Merge and archive", update: "Update from the base" },
  "pt-BR": { merge: "Merge e arquivar", update: "Atualizar com a base" },
} as const;

type Lang = keyof typeof WORDS;

/** A card ahead of and behind its base; the host holds every request until the test answers it. */
function renderReview(lang: Lang) {
  const sent: string[] = [];
  const waiting: Array<(value: unknown) => void> = [];
  const controller = new AssistantController({
    storage: { getItem: () => null, setItem: () => {} },
    api: fakeAssistant({ supported: false }).assistant,
    hosts: () => [{ id: "h1", online: true, assistant: true }],
    secrets: () => [],
    language: () => lang,
    request: async () => ({ ok: true, data: {} }) as never,
  });
  const store = {
    assistant: controller,
    hostRequest: (_host: string, type: string) => {
      sent.push(type);
      return new Promise((resolve) => waiting.push(resolve));
    },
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
          changes={{ base: "main", position: { ahead: 1, behind: 1 } } as never}
          refresh={async () => {}}
        />
      </TooltipProvider>
    </TContext.Provider>,
  );
  return {
    sent,
    /** The host answers what it holds: done, or refused. */
    answer: async (ok: boolean) => {
      await act(async () => {
        for (const resolve of waiting.splice(0))
          resolve(ok ? { ok: true, data: {} } : { ok: false, code: "internal", message: "no" });
      });
    },
  };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;

const press = (target: HTMLElement | null) =>
  act(async () => {
    target?.focus();
    fireEvent.click(target as HTMLElement);
  });

/** Presses Merge and confirms in the dialog; the host has not answered yet. */
async function confirmedMerge(lang: Lang) {
  const w = WORDS[lang];
  await press(button(w.merge));
  await settle(() => screen.queryByRole("alertdialog") !== null);
  const dialog = screen.queryByRole("alertdialog") as HTMLElement;
  await act(async () => {
    fireEvent.click(within(dialog).queryByRole("button", { name: w.merge }) as HTMLElement);
  });
  await settle(() => screen.queryByRole("alertdialog") === null);
}

for (const lang of ["en", "pt-BR"] as const) {
  const w = WORDS[lang];
  describe(`card review: a merge or an update in flight (${lang}, #5252)`, () => {
    test("a confirmed merge makes Merge and Update busy and off until the host answers", async () => {
      const host = renderReview(lang);
      await confirmedMerge(lang);
      expect(host.sent).toEqual(["card.mergeLocal"]);
      for (const name of [w.merge, w.update]) {
        expect(button(name)?.getAttribute("aria-busy")).toBe("true");
        expect(button(name)?.disabled).toBe(true);
      }
      await host.answer(true);
      expect(await settleMaybe(() => button(w.merge)?.getAttribute("aria-busy") === null)).toBe(
        true,
      );
      expect(button(w.update)?.disabled).toBe(false);
    });

    test("Merge pressed again while the merge runs sends nothing", async () => {
      const host = renderReview(lang);
      await confirmedMerge(lang);
      await press(button(w.merge));
      await stays(() => screen.queryByRole("alertdialog") === null);
      expect(host.sent).toEqual(["card.mergeLocal"]);
    });

    test("the dialog's Merge pressed twice in one go sends one merge", async () => {
      const host = renderReview(lang);
      await press(button(w.merge));
      await settle(() => screen.queryByRole("alertdialog") !== null);
      const dialog = screen.queryByRole("alertdialog") as HTMLElement;
      const confirm = within(dialog).queryByRole("button", { name: w.merge }) as HTMLElement;
      await act(async () => {
        fireEvent.click(confirm);
        fireEvent.click(confirm);
      });
      expect(host.sent).toEqual(["card.mergeLocal"]);
    });

    test("Merge pressed while an update runs does not open the dialog", async () => {
      const host = renderReview(lang);
      await press(button(w.update));
      expect(host.sent).toEqual(["card.updateFromBase"]);
      expect(button(w.update)?.getAttribute("aria-busy")).toBe("true");
      expect(button(w.update)?.disabled).toBe(true);
      await press(button(w.merge));
      await stays(() => screen.queryByRole("alertdialog") === null);
      expect(host.sent).toEqual(["card.updateFromBase"]);
    });

    test("a merge the host refuses frees both buttons and shows the alert", async () => {
      const host = renderReview(lang);
      await confirmedMerge(lang);
      await host.answer(false);
      expect(await settleMaybe(() => screen.queryByRole("alert") !== null)).toBe(true);
      await uiIdle();
      expect(button(w.merge)?.disabled).toBe(false);
      expect(button(w.update)?.disabled).toBe(false);
    });
  });
}
