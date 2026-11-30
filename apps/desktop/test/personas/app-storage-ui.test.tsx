import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { waiter } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { PersonasPage } = await import("../../src/features/personas/page.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);
const settle = waiter(1500);

/**
 * The Personas page of a host with no personas, and an app whose storage refuses every write once
 * `fillUp` is called (a full or blocked browser storage).
 */
function mount(language: "en" | "pt-BR", kept = false) {
  const mem = memoryPlatform(false, language);
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "alfa", online: true, features: ["personas"] }]);
  if (kept) {
    store.personas.global.save({
      id: "mine",
      name: "Mine",
      description: "Mine to keep",
      body: "Write the test first.",
    } as never);
  }
  store.hostCommand = (async () => ({ personas: [] })) as never;
  store.hostRequest = (async () => ({ ok: true, data: {} })) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <PersonasPage store={store} go={() => {}} />
    </TContext.Provider>,
  );
  const fillUp = () => {
    mem.platform.storage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
  };
  return { store, fillUp };
}

const button = (name: string) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = async (name: string) => {
  const target = button(name);
  expect(target).not.toBeNull();
  await act(async () => {
    fireEvent.click(target as HTMLElement);
  });
};
const fill = async (label: string, value: string) => {
  const field = screen.queryByLabelText(label);
  expect(field).not.toBeNull();
  await act(async () => {
    fireEvent.change(field as HTMLElement, { target: { value } });
  });
};
/**
 * A write nobody catches escapes as an unhandled rejection, which would end a red test by an error
 * instead of its assertion: what must hold is what the person sees.
 */
async function uncaught(run: () => Promise<void>): Promise<void> {
  const ignore = () => {};
  process.on("unhandledRejection", ignore);
  process.on("uncaughtException", ignore);
  try {
    await run();
  } finally {
    process.off("unhandledRejection", ignore);
    process.off("uncaughtException", ignore);
  }
}

/** What the alerts on the page say. */
const alerts = () => screen.queryAllByRole("alert").map((n) => n.textContent ?? "");
const said = (text: string) => alerts().some((line) => line.includes(text));

describe.each([
  [
    "en",
    {
      newPersona: "New persona",
      id: "Id",
      name: "Name",
      description: "Description",
      body: "Instructions",
      place: "Where to keep it",
      project: "Project",
      save: "Save persona",
      removeFor: "Remove Mine",
      remove: "Remove",
      storage: "storage",
    },
  ],
  [
    "pt-BR",
    {
      newPersona: "Nova persona",
      id: "Id",
      name: "Nome",
      description: "Descrição",
      body: "Instruções",
      place: "Onde guardar",
      project: "Projeto",
      save: "Salvar persona",
      removeFor: "Remover Mine",
      remove: "Remover",
      storage: "armazenamento",
    },
  ],
] as const)(
  "personas kept in the app: a storage that refuses the write (%s)",
  (language, words) => {
    test("Save says the app could not keep the persona, and the editor stays open and ready", async () => {
      const { fillUp } = mount(language);
      await settle(() => button(words.newPersona) !== null);
      await press(words.newPersona);
      await fill(words.id, "mine");
      await fill(words.name, "Mine");
      await fill(words.description, "Mine to keep");
      await fill(words.body, "Write the test first.");
      await fill(words.place, "app");
      fillUp();
      await uncaught(async () => {
        await press(words.save);
        await settle(() => said(words.storage));
      });
      expect(button(words.save)?.disabled).toBe(false);
    });

    test("Remove of a persona kept in the app says it was not removed", async () => {
      const { fillUp } = mount(language, true);
      await settle(() => screen.queryByLabelText(words.project) !== null);
      await fill(words.project, "@app");
      await settle(() => button(words.removeFor) !== null);
      fillUp();
      await uncaught(async () => {
        await press(words.removeFor);
        // A write that throws reaches the press through React's event dispatch: what the person sees is checked below.
        await press(words.remove).catch(() => {});
        await settle(() => said(words.storage));
      });
      expect(said("Mine")).toBe(true);
      // The persona is still listed: nothing was removed.
      expect(button(words.removeFor) !== null).toBe(true);
    });
  },
);
