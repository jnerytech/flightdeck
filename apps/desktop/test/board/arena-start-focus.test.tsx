import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { ArenaStartForm } = await import("../../src/features/board/arena-start-form.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

const WORDS = {
  en: { model: "Model of variant", add: "Add variant", remove: "Remove variant" },
  "pt-BR": { model: "Modelo da variante", add: "Adicionar variante", remove: "Remover variante" },
} as const;

const open = (lang: "en" | "pt-BR") => {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 60_000 });
  store.i18n.start();
  render(
    <TContext.Provider value={store.i18n.t}>
      <ArenaStartForm onStart={() => {}} onClose={() => {}} />
    </TContext.Provider>,
  );
};

/** Presses a button the way a keyboard does: it holds the focus first, and the change that follows may take it away. */
const press = async (name: string) => {
  const button = screen.queryByRole("button", { name });
  expect(button).not.toBeNull();
  (button as HTMLElement).focus();
  await act(async () => {
    fireEvent.click(button as HTMLElement);
  });
};

/** A boolean, so a wait never prints the DOM. */
const focusOn = (control: () => Element | null) => {
  const found = control();
  return found !== null && document.activeElement === found;
};

describe("arena-start-form: the keyboard focus stays on a control of the form (#5016)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    const w = WORDS[lang];

    test(`${lang}: ${w.add} puts the focus on the new variant's model field, also when the add button goes away at 4`, async () => {
      open(lang);
      for (const n of [3, 4]) {
        await press(w.add);
        const field = () => screen.queryByLabelText(`${w.model} ${n}`);
        await settleMaybe(() => focusOn(field), 1500);
        expect(
          focusOn(field),
          `variant ${n}: the focus is on ${document.activeElement?.tagName}`,
        ).toBe(true);
      }
      expect(screen.queryByRole("button", { name: w.add }) === null).toBe(true); // NOSONAR: toBeNull/toBeUndefined would print the DOM node on failure
    });

    test(`${lang}: ${w.remove} puts the focus on ${w.add}`, async () => {
      open(lang);
      await press(w.add);
      await press(`${w.remove} 3`);
      const add = () => screen.queryByRole("button", { name: w.add });
      await settleMaybe(() => focusOn(add), 1500);
      expect(focusOn(add), `the focus is on ${document.activeElement?.tagName}`).toBe(true);
    });
  }
});
