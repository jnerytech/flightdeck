import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe, uiIdle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { useHostHooks } = await import("../../src/features/hosts/host-hooks.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: {
    panel: "Claude Code hooks",
    asking: "checking…",
    absent: "absent",
    installed: "installed",
    install: "Install hooks",
    uninstall: "Remove hooks",
    unread: "The host did not report the hooks status.",
    retry: "Try again",
    notChanged: "The host did not accept the change. The state shown is the last one it reported.",
  },
  "pt-BR": {
    panel: "Hooks do Claude Code",
    asking: "consultando…",
    absent: "ausentes",
    installed: "instalados",
    install: "Instalar hooks",
    uninstall: "Remover hooks",
    unread: "O host não informou o estado dos hooks.",
    retry: "Tentar de novo",
    notChanged: "O host não aceitou a mudança. O estado mostrado é o último que ele informou.",
  },
} as const;

type Answer = () => Promise<unknown>;
const ABSENT = { status: "absent", settingsPath: "~/.claude/settings.json" };
const INSTALLED = { status: "installed", settingsPath: "~/.claude/settings.json" };

type Store = InstanceType<typeof AppStore>;

/** `useHostHooks` mounted the way the host page does: the section, then the dialog. */
function Harness(props: Readonly<{ store: Store; host: object }>) {
  const hooks = useHostHooks(props.store, props.host as never);
  return (
    // The app shell's content region, where a lost focus lands.
    <main id="app-content" tabIndex={-1}>
      {hooks.section}
      {hooks.dialog}
      {/* The way the Health section asks for a new read. */}
      <button type="button" onClick={hooks.refresh}>
        read again
      </button>
    </main>
  );
}

/** The hooks section of an online host, `answers` by command type (a command with no answer is refused: `null`). */
function mount(lang: "en" | "pt-BR", answers: Record<string, Answer>) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  store.hostCommand = (async (_host: string, type: string) =>
    (await answers[type]?.()) ?? null) as never;
  store.refreshSetup = (async () => {}) as never;
  const host = {
    id: "h1",
    name: "alfa",
    url: "ws://x",
    token: "",
    status: "online",
    info: null,
    hostInfo: { daemonVersion: "x", features: ["central"] },
    incompatibility: null,
    daemonUpdate: null,
    sessions: [],
  };
  const view = render(
    <TContext.Provider value={store.i18n.t}>
      <Harness store={store} host={host} />
    </TContext.Provider>,
  );
  /** The same host with another connection status, as the app shows it when the connection drops. */
  return (status: string) =>
    view.rerender(
      <TContext.Provider value={store.i18n.t}>
        <Harness store={store} host={{ ...host, status }} />
      </TContext.Provider>,
    );
}

const section = (lang: "en" | "pt-BR") => screen.queryByRole("region", { name: WORDS[lang].panel });
const inPanel = (lang: "en" | "pt-BR", text: string) =>
  section(lang) !== null && within(section(lang) as HTMLElement).queryByText(text) !== null;
const button = (lang: "en" | "pt-BR", name: string) =>
  section(lang) === null
    ? null
    : within(section(lang) as HTMLElement).queryByRole("button", { name });

/** Presses a panel button, then the confirm button of the dialog it opens. */
async function confirm(lang: "en" | "pt-BR", name: string) {
  const opener = button(lang, name);
  expect(opener).not.toBeNull();
  if (opener) fireEvent.click(opener);
  const dialog = screen.queryByRole("alertdialog");
  expect(dialog).not.toBeNull();
  const yes = dialog && within(dialog).queryByRole("button", { name });
  expect(yes).not.toBeNull();
  await act(async () => {
    if (yes) fireEvent.click(yes);
  });
}

/** A browser never gives the focus to a disabled button; happy-dom does. This makes it behave like one while `run` goes. */
async function withBrowserFocus(run: () => Promise<void>) {
  const proto = window.HTMLElement.prototype;
  const original = proto.focus;
  proto.focus = function (this: HTMLElement, ...args: Parameters<typeof original>) {
    if (this instanceof window.HTMLButtonElement && this.disabled) return;
    original.apply(this, args);
  };
  try {
    await run();
  } finally {
    proto.focus = original;
  }
}

describe.each(["en", "pt-BR"] as const)("the hooks panel of a host (%s)", (lang) => {
  test("a refused status read says so, with a way to try again, and does not read checking for good (#4537)", async () => {
    mount(lang, { "hooks.status": async () => null });
    await settleMaybe(() => inPanel(lang, WORDS[lang].unread));
    expect({
      unread: inPanel(lang, WORDS[lang].unread),
      retry: button(lang, WORDS[lang].retry) !== null,
      checking: inPanel(lang, WORDS[lang].asking),
    }).toEqual({ unread: true, retry: true, checking: false });
  });

  test("Try again reads the status once more and shows what the host answers (#4537)", async () => {
    let reads = 0;
    mount(lang, { "hooks.status": async () => (++reads === 1 ? null : INSTALLED) });
    await settleMaybe(() => button(lang, WORDS[lang].retry) !== null);
    const retry = button(lang, WORDS[lang].retry);
    expect(retry).not.toBeNull();
    await act(async () => {
      if (retry) fireEvent.click(retry);
    });
    await settleMaybe(() => inPanel(lang, WORDS[lang].installed));
    expect({
      installed: inPanel(lang, WORDS[lang].installed),
      unread: inPanel(lang, WORDS[lang].unread),
      retry: button(lang, WORDS[lang].retry) !== null,
    }).toEqual({ installed: true, unread: false, retry: false });
  });

  test("while a confirmed install runs, its button is busy and Remove waits; the answer is announced (#4538)", async () => {
    let finish: (value: unknown) => void = () => {};
    mount(lang, {
      "hooks.status": async () => ABSENT,
      "hooks.install": () => new Promise((resolve) => (finish = resolve)),
    });
    await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
    await confirm(lang, WORDS[lang].install);
    const during = {
      busy: button(lang, WORDS[lang].install)?.getAttribute("aria-busy") === "true",
      removeWaits: button(lang, WORDS[lang].uninstall)?.hasAttribute("disabled") === true,
    };
    await act(async () => finish(INSTALLED));
    await settleMaybe(() => inPanel(lang, WORDS[lang].installed));
    const line =
      section(lang) && within(section(lang) as HTMLElement).queryByText(WORDS[lang].installed);
    expect({ ...during, announced: line?.closest("output") != null }).toEqual({
      busy: true,
      removeWaits: true,
      announced: true,
    });
  });

  test("a refused install says so next to the buttons and keeps the state it showed (#4538)", async () => {
    mount(lang, { "hooks.status": async () => ABSENT, "hooks.install": async () => null });
    await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
    await confirm(lang, WORDS[lang].install);
    await settleMaybe(() => inPanel(lang, WORDS[lang].notChanged));
    expect({
      said: inPanel(lang, WORDS[lang].notChanged),
      stillAbsent: inPanel(lang, WORDS[lang].absent),
      again: button(lang, WORDS[lang].install)?.hasAttribute("disabled") === false,
    }).toEqual({ said: true, stillAbsent: true, again: true });
  });

  test("a write that answers after the dialog has closed gives the focus to its button (#4997)", () =>
    withBrowserFocus(async () => {
      let finish: (value: unknown) => void = () => {};
      mount(lang, {
        "hooks.status": async () => ABSENT,
        "hooks.install": () => new Promise((resolve) => (finish = resolve)),
      });
      await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
      // A keyboard user: the button holds the focus when the dialog opens.
      button(lang, WORDS[lang].install)?.focus();
      await confirm(lang, WORDS[lang].install);
      // The dialog's own close step runs while the pressed button is still off.
      await uiIdle();
      await act(async () => finish(INSTALLED));
      await settleMaybe(() => inPanel(lang, WORDS[lang].installed));
      expect(document.activeElement === button(lang, WORDS[lang].install)).toBe(true);
    }));

  test("Cancel gives the focus back to the button that opened the dialog (#4997)", async () => {
    mount(lang, { "hooks.status": async () => ABSENT });
    await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
    const opener = button(lang, WORDS[lang].uninstall);
    expect(opener).not.toBeNull();
    (opener as HTMLElement).focus();
    fireEvent.click(opener as HTMLElement);
    const dialog = screen.queryByRole("alertdialog");
    expect(dialog).not.toBeNull();
    const cancel = dialog && within(dialog).queryByRole("button", { name: /^(Cancel|Cancelar)$/ });
    expect(cancel).not.toBeNull();
    await act(async () => {
      if (cancel) fireEvent.click(cancel);
    });
    await uiIdle();
    expect(document.activeElement === button(lang, WORDS[lang].uninstall)).toBe(true);
  });

  test("Cancel after the host went offline puts the focus in the panel, not on the page (#4997)", () =>
    withBrowserFocus(async () => {
      const setStatus = mount(lang, { "hooks.status": async () => ABSENT });
      await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
      button(lang, WORDS[lang].install)?.focus();
      const opener = button(lang, WORDS[lang].install);
      expect(opener).not.toBeNull();
      fireEvent.click(opener as HTMLElement);
      await act(async () => setStatus("offline"));
      const dialog = screen.queryByRole("alertdialog");
      const cancel =
        dialog && within(dialog).queryByRole("button", { name: /^(Cancel|Cancelar)$/ });
      expect(cancel).not.toBeNull();
      await act(async () => {
        if (cancel) fireEvent.click(cancel);
      });
      await uiIdle();
      expect(section(lang)?.contains(document.activeElement) ?? false).toBe(true);
    }));

  /** A status read that waits until the test answers it; the next ones answer at once with `later`. */
  function slowFirst(later: unknown) {
    let reads = 0;
    let late: (value: unknown) => void = () => {};
    const status = () =>
      ++reads === 1 ? new Promise((resolve) => (late = resolve)) : Promise.resolve(later);
    return { status, answerFirst: (value: unknown) => late(value) };
  }
  const readAgain = async () => {
    await act(async () => {
      fireEvent.click(screen.queryByRole("button", { name: "read again" }) as HTMLElement);
    });
  };

  test("an older read that answers after a newer one does not overwrite what the newer one showed", async () => {
    const reads = slowFirst(ABSENT);
    mount(lang, { "hooks.status": reads.status });
    await readAgain();
    await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
    await act(async () => reads.answerFirst(INSTALLED));
    await uiIdle();
    expect({
      absent: inPanel(lang, WORDS[lang].absent),
      installed: inPanel(lang, WORDS[lang].installed),
    }).toEqual({ absent: true, installed: false });
  });

  test("an older read that is refused after a newer one answered does not raise the alert", async () => {
    const reads = slowFirst(INSTALLED);
    mount(lang, { "hooks.status": reads.status });
    await readAgain();
    await settleMaybe(() => inPanel(lang, WORDS[lang].installed));
    await act(async () => reads.answerFirst(null));
    await uiIdle();
    expect({
      installed: inPanel(lang, WORDS[lang].installed),
      unread: inPanel(lang, WORDS[lang].unread),
    }).toEqual({ installed: true, unread: false });
  });

  test("a read that answers clears the note of a refused change", async () => {
    mount(lang, { "hooks.status": async () => ABSENT, "hooks.install": async () => null });
    await settleMaybe(() => inPanel(lang, WORDS[lang].absent));
    await confirm(lang, WORDS[lang].install);
    await settleMaybe(() => inPanel(lang, WORDS[lang].notChanged));
    const noted = inPanel(lang, WORDS[lang].notChanged);
    await readAgain();
    await settleMaybe(() => !inPanel(lang, WORDS[lang].notChanged));
    expect({ noted, cleared: !inPanel(lang, WORDS[lang].notChanged) }).toEqual({
      noted: true,
      cleared: true,
    });
  });
});
