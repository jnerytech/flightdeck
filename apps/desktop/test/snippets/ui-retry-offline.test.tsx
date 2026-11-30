import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { RequestError } from "../../src/features/hosts/host-connection.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { interceptWire } from "../fake-host.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle, settleMaybe, uiIdle } from "../wait.ts";
import { snippetsHost } from "./ui-setup.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { App } = await import("../../src/app/App.tsx");

setDefaultTimeout(30_000);

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: {
    failed: "Could not read this host's snippets.",
    retry: "Try again",
    create: "New snippet",
    name: "Name",
    editEco: "Edit eco",
  },
  "pt-BR": {
    failed: "Não foi possível ler os snippets deste host.",
    retry: "Tentar de novo",
    create: "Novo snippet",
    name: "Nome",
    editEco: "Editar eco",
  },
} as const;

type Intercept = (type: string, payload: unknown, next: () => Promise<unknown>) => Promise<unknown>;
const refuse: Intercept = (type, _payload, next) =>
  type === "snippets.list" ? Promise.reject(new RequestError("bad_thing", "No room left")) : next();

async function open(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  const h = await snippetsHost(cleanups, store);
  await h.save({ name: "eco", type: "command", run: "echo eco" });
  const hooks: { intercept: Intercept } = { intercept: (_type, _payload, next) => next() };
  render(<App store={store} />);
  await settle(() => screen.queryByRole("button", { name: "Snippets" }) !== null);
  await settle(() => store.getState().hosts[0]?.status === "online");
  interceptWire(store, h.hostId, (type, payload, next) => hooks.intercept(type, payload, next));
  return { store, hooks, w: WORDS[language] };
}

const goToSnippets = async () => {
  await act(async () => {
    fireEvent.click(screen.queryByRole("button", { name: "Snippets" }) as HTMLElement);
  });
};
const press = async (name: string) => {
  const target = screen.getByRole("button", { name });
  target.focus();
  await act(async () => {
    fireEvent.click(target);
  });
};
const where = () =>
  `the focus is on ${document.activeElement?.tagName}: ${document.activeElement?.textContent?.slice(0, 30)}`;
const setStatus = async (store: Awaited<ReturnType<typeof open>>["store"], status: string) => {
  await act(async () => {
    (store as unknown as { update(p: object): void }).update({
      hosts: store.getState().hosts.map((h) => ({ ...h, status })),
    });
  });
};

// Issue #5180: Try again takes the button that was pressed; the focus stays in the page.
describe.each(["en", "pt-BR"] as const)("snippets-ui: focus after Try again (%s)", (language) => {
  test("a read refused again leaves the focus on the new Try again button", async () => {
    const d = await open(language);
    d.hooks.intercept = refuse;
    await goToSnippets();
    await settle(() => screen.queryByText(d.w.failed) !== null);
    await uiIdle();
    await press(d.w.retry);
    await uiIdle();
    await settleMaybe(
      () =>
        document.activeElement?.textContent === d.w.retry &&
        document.activeElement?.tagName === "BUTTON",
      1500,
    );
    expect(
      document.activeElement?.tagName === "BUTTON" &&
        document.activeElement.textContent === d.w.retry,
      where(),
    ).toBe(true);
  });

  test("a read that answers moves the focus into the snippets list", async () => {
    const d = await open(language);
    d.hooks.intercept = refuse;
    await goToSnippets();
    await settle(() => screen.queryByText(d.w.failed) !== null);
    await uiIdle();
    d.hooks.intercept = (_type, _payload, next) => next();
    await press(d.w.retry);
    await settle(() => screen.queryByRole("button", { name: d.w.editEco }) !== null);
    await uiIdle();
    const list = screen.queryByRole("list", { name: "Snippets" });
    await settleMaybe(() => list?.contains(document.activeElement) === true, 1500);
    expect(list?.contains(document.activeElement) === true, where()).toBe(true);
  });
});

// Issue #5181: the editor holds what the person typed; a host that blinks does not take it away.
describe.each(["en", "pt-BR"] as const)("snippets-ui: the editor and the host (%s)", (language) => {
  test("the editor and its draft stay on screen while the host is offline and when it is back", async () => {
    const d = await open(language);
    await goToSnippets();
    await settle(() => screen.queryByRole("button", { name: d.w.create }) !== null);
    await press(d.w.create);
    await act(async () => {
      fireEvent.change(screen.getByLabelText(d.w.name), { target: { value: "draft" } });
    });
    await setStatus(d.store, "offline");
    await uiIdle();
    expect(screen.queryByLabelText(d.w.name) !== null, "the editor left with the host").toBe(true);
    await setStatus(d.store, "online");
    await uiIdle();
    const field = screen.queryByLabelText(d.w.name) as HTMLInputElement | null;
    expect(field?.value, "the typed name is gone").toBe("draft");
  });
});
