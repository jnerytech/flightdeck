import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { AppStore } from "../../src/lib/app-store.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, waitFor } from "../fixtures.ts";
import { fakeXterm } from "../terminal/fakes.ts";
import { settleMaybe } from "../wait.ts";
import { snippetsHost } from "./ui-setup.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { TerminalPage } = await import("../../src/features/terminal/page.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  cleanup();
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

const WORDS = {
  en: { live: "Live", failed: "Could not read this host's snippets.", retry: "Try again" },
  "pt-BR": {
    live: "Ao vivo",
    failed: "Não foi possível ler os snippets deste host.",
    retry: "Tentar de novo",
  },
};

const REFUSED = { ok: false, code: "bad_thing", message: "No room left" };
const HOST_LIST = {
  ok: true,
  data: { snippets: [{ id: "h1", name: "eco", type: "command", run: "echo eco" }], file: null },
};

/** A terminal tab whose host answers each read of the list with `reply()`, which a test can swap. */
async function open(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 60_000 });
  cleanups.push(() => store.dispose());
  store.i18n.start();
  const h = await snippetsHost(cleanups, store);
  const { terminalId } = await store.terminals.host(h.hostId).open(h.d.project, 80, 24);
  const x = fakeXterm();
  render(
    <TContext.Provider value={store.i18n.t}>
      <TerminalPage
        store={store}
        hostId={h.hostId}
        terminalId={terminalId}
        deps={x.deps}
        onClosed={() => {}}
      />
    </TContext.Provider>,
  );
  await waitFor(() => screen.queryByText(WORDS[language].live) !== null);
  const host: { reply: () => unknown } = { reply: () => REFUSED };
  store.hostRequest = (async () => host.reply()) as never;
  await act(async () => {
    x.chord(" ");
  });
  await settleMaybe(() => screen.queryByText(WORDS[language].failed) !== null, 1500);
  return { host, w: WORDS[language] };
}

const retryButton = (name: string) => screen.queryByRole("button", { name });
const pressRetry = async (name: string) => {
  const target = screen.getByRole("button", { name });
  target.focus();
  await act(async () => {
    fireEvent.click(target);
  });
};

// Issue #5187: the picker reads quietly and offers its own Try again.
describe.each(["en", "pt-BR"] as const)("snippets-uso: the picker's Try again (%s)", (language) => {
  test("a refused list offers Try again next to the failure text", async () => {
    const d = await open(language);
    expect(retryButton(d.w.retry) !== null, "the picker has no Try again").toBe(true);
  });

  test("Try again with a host that answers offers the host's snippets and drops the failure", async () => {
    const d = await open(language);
    d.host.reply = () => HOST_LIST;
    expect(retryButton(d.w.retry) !== null, "the picker has no Try again").toBe(true);
    await pressRetry(d.w.retry);
    await settleMaybe(() => screen.queryByRole("option", { name: "eco" }) !== null, 1500);
    expect(
      screen.queryByRole("option", { name: "eco" }) !== null,
      "the snippet is not offered",
    ).toBe(true);
    expect(screen.queryByText(d.w.failed) === null, "the failure text stays").toBe(true);
  });

  test("Try again that is answered leaves the focus inside the dialog, not on the page body", async () => {
    const d = await open(language);
    d.host.reply = () => HOST_LIST;
    expect(retryButton(d.w.retry) !== null, "the picker has no Try again").toBe(true);
    await pressRetry(d.w.retry);
    await settleMaybe(() => screen.queryByRole("option", { name: "eco" }) !== null, 1500);
    const dialog = screen.queryByRole("dialog");
    await settleMaybe(() => dialog?.contains(document.activeElement) === true, 1000);
    expect(
      dialog?.contains(document.activeElement) === true,
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
  });

  test("Try again refused again keeps the focus inside the dialog", async () => {
    const d = await open(language);
    expect(retryButton(d.w.retry) !== null, "the picker has no Try again").toBe(true);
    await pressRetry(d.w.retry);
    await settleMaybe(() => screen.queryByText(d.w.failed) !== null, 1500);
    const dialog = screen.queryByRole("dialog");
    expect(
      dialog?.contains(document.activeElement) === true,
      `the focus is on ${document.activeElement?.tagName}`,
    ).toBe(true);
  });
});
