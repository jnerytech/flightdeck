import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe, waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonaSwitch } = await import("../../src/features/personas/persona-switch.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

const WORDS = {
  en: {
    trigger: /^Persona(:|$)/,
    apply: "Apply",
    clear: "Back to normal",
    label: "Apply to this session (as an instruction)",
  },
  "pt-BR": {
    trigger: /^Persona(:|$)/,
    apply: "Aplicar",
    clear: "Voltar ao normal",
    label: "Aplicar nesta sessão (como instrução)",
  },
} as const;

/**
 * An open session's Persona control, with a host that has not answered the instruction yet. `sent`
 * counts the commands the host received; `answer` lets the first one come back.
 */
function mount(language: "en" | "pt-BR", current: boolean) {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  const sent: string[] = [];
  let answer = () => {};
  store.hostCommand = ((_host: string, type: string) => {
    if (type === "personas.list")
      return Promise.resolve({
        personas: [{ id: "qa", name: "QA", description: "d", scope: "pack" }],
      });
    sent.push(type);
    return new Promise((resolve) => {
      answer = () =>
        resolve({ persona: current ? null : { id: "qa", name: "QA" }, delivery: "sent" });
    });
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonaSwitch
        store={store}
        hostId="h1"
        target={{ sessionId: "s1" }}
        current={(current ? { id: "qa", name: "QA" } : null) as never}
      />
    </TContext.Provider>,
  );
  return { sent, answer: () => answer() };
}

const button = (name: string | RegExp) =>
  screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = async (name: string | RegExp) => {
  const target = button(name);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.click(target as HTMLElement);
  });
};

describe.each(["en", "pt-BR"] as const)(
  "persona switch on an open session: a second press while the host has not answered (%s)",
  (language) => {
    const words = WORDS[language];

    test("Apply sends the instruction once", async () => {
      const { sent } = mount(language, false);
      await press(words.trigger);
      await settle(
        () =>
          (screen.queryByLabelText(words.label) as HTMLSelectElement | null)?.options.length === 2,
      );
      await act(async () => {
        fireEvent.change(screen.queryByLabelText(words.label) as HTMLElement, {
          target: { value: "host:qa" },
        });
      });
      await press(words.apply);
      await press(words.apply);
      expect(sent.filter((type) => type === "session.applyPersona").length).toBe(1);
    });

    test("Back to normal sends the instruction once", async () => {
      const { sent } = mount(language, true);
      await press(words.trigger);
      await press(words.clear);
      await press(words.clear);
      expect(sent.filter((type) => type === "session.clearPersona").length).toBe(1);
    });
  },
);

// #5108: Back to normal leaves the screen when the host answers; the focus goes to the picker, not to the page.
describe.each(["en", "pt-BR"] as const)(
  "persona switch on an open session: focus after Back to normal (%s)",
  (language) => {
    const words = WORDS[language];

    test("the focus lands on the picker once the answer removes the button", async () => {
      const { answer } = mount(language, true);
      await press(words.trigger);
      const clear = button(words.clear);
      expect(clear).not.toBeNull();
      clear?.focus();
      await press(words.clear);
      await act(async () => answer());
      await settle(() => button(words.clear) === null);
      const focused = await settleMaybe(
        () => document.activeElement === screen.queryByLabelText(words.label),
        1000,
      );
      expect(focused).toBe(true);
    });

    test("a focus the person moved elsewhere meanwhile stays where it is", async () => {
      const { answer } = mount(language, true);
      await press(words.trigger);
      await press(words.clear);
      button(words.trigger)?.focus();
      await act(async () => answer());
      await settle(() => button(words.clear) === null);
      const pulled = await settleMaybe(
        () => document.activeElement === screen.queryByLabelText(words.label),
        500,
      );
      expect(pulled).toBe(false);
      expect(document.activeElement === button(words.trigger)).toBe(true);
    });
  },
);

// #5112: the two commands share one wait, but only the pressed one is busy; the other is off without saying it works.
describe.each(["en", "pt-BR"] as const)(
  "persona switch on an open session: only the pressed command is busy (%s)",
  (language) => {
    const words = WORDS[language];

    test("while Back to normal waits, Apply is off but not busy", async () => {
      const { answer } = mount(language, true);
      await press(words.trigger);
      await settle(
        () =>
          (screen.queryByLabelText(words.label) as HTMLSelectElement | null)?.options.length === 2,
      );
      await act(async () => {
        fireEvent.change(screen.queryByLabelText(words.label) as HTMLElement, {
          target: { value: "host:qa" },
        });
      });
      expect(button(words.apply)?.disabled).toBe(false);
      await press(words.clear);
      const apply = button(words.apply);
      expect([
        button(words.clear)?.getAttribute("aria-busy"),
        apply?.getAttribute("aria-busy") ?? null,
        apply?.disabled,
      ]).toEqual(["true", null, true]);
      await act(async () => answer());
    });
  },
);
