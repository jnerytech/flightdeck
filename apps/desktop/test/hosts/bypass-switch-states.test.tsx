import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const { useState } = await import("react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { BypassSwitch } = await import("../../src/features/hosts/bypass-switch.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: {
    allow: "Allow sessions without prompts",
    turnOff: "Turn off",
    on: "On: sessions can run without permission prompts.",
    off: "Off on this host.",
  },
  "pt-BR": {
    allow: "Permitir sessões sem pedidos",
    turnOff: "Desligar",
    on: "Ligado: as sessões podem rodar sem pedidos de permissão.",
    off: "Desligado neste host.",
  },
} as const;

type Store = InstanceType<typeof AppStore>;

/** The switch with the host's setting held in state, so the reload the switch asks for flips it like the real one. */
function Harness(props: Readonly<{ store: Store }>) {
  const [allowed, setAllowed] = useState(false);
  props.store.reloadHostInfo = (async () => setAllowed((on) => !on)) as never;
  const host = {
    id: "h1",
    name: "alfa",
    status: "online",
    hostInfo: { daemonVersion: "x", features: [], allowBypassPermissions: allowed },
  };
  return <BypassSwitch store={props.store} host={host as never} />;
}

/** The switch of an online host that answers a change with `answer`. */
function mount(lang: "en" | "pt-BR", answer: () => Promise<unknown>) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  store.approval.bypassPayload = (async () => ({
    kind: "payload",
    payload: { allow: true, confirm: true },
  })) as never;
  store.hostRequest = answer as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <Harness store={store} />
    </TContext.Provider>,
  );
}

const button = (name: string) => screen.queryByRole("button", { name });

/** Presses Allow, then the confirm button of the dialog. */
async function allow(lang: "en" | "pt-BR") {
  const opener = button(WORDS[lang].allow);
  expect(opener).not.toBeNull();
  // A person's click or Enter leaves the focus on the button; the dialog gives it back there when it closes.
  opener?.focus();
  if (opener) fireEvent.click(opener);
  const dialog = screen.queryByRole("alertdialog");
  expect(dialog).not.toBeNull();
  const yes = dialog && within(dialog).queryByRole("button", { name: WORDS[lang].allow });
  expect(yes).not.toBeNull();
  await act(async () => {
    if (yes) fireEvent.click(yes);
  });
}

describe.each(["en", "pt-BR"] as const)("the permissions switch of a host (%s)", (lang) => {
  test("the new state is announced as a status when the switch flips (#4539)", async () => {
    mount(lang, async () => ({ ok: true, data: {} }));
    await allow(lang);
    await settleMaybe(() => screen.queryByText(WORDS[lang].on) !== null);
    expect({
      on: screen.queryByText(WORDS[lang].on)?.closest("output") != null,
      turnOff: button(WORDS[lang].turnOff) !== null,
    }).toEqual({ on: true, turnOff: true });
  });

  test("while the change runs, the pressed button is busy (#4539)", async () => {
    let finish: (value: unknown) => void = () => {};
    mount(lang, () => new Promise((resolve) => (finish = resolve)));
    await allow(lang);
    const busy = button(WORDS[lang].allow)?.getAttribute("aria-busy") === "true";
    await act(async () => finish({ ok: true, data: {} }));
    await settleMaybe(() => button(WORDS[lang].turnOff) !== null);
    expect({ busy, done: button(WORDS[lang].turnOff) !== null }).toEqual({
      busy: true,
      done: true,
    });
  });

  test("the focus stays on the switch's button when it flips (#4539)", async () => {
    mount(lang, async () => ({ ok: true, data: {} }));
    await allow(lang);
    const focused = () => {
      const now = button(WORDS[lang].turnOff);
      return now !== null && document.activeElement === now;
    };
    await settleMaybe(focused);
    expect(focused()).toBe(true);
  });
});
