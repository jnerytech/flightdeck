import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { HostLogs } = await import("../../src/features/hosts/host-logs.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    copy: "Copy the host's last log lines",
    one: "1 log line copied.",
    two: "2 log lines copied.",
  },
  "pt-BR": {
    copy: "Copiar as últimas linhas de log do host",
    one: "1 linha de log copiada.",
    two: "2 linhas de log copiadas.",
  },
} as const;

/** The host's log button over a host that answers `logs.tail` with `lines`; the toasts it raised. */
async function copied(lang: Lang, lines: string[]) {
  const mem = memoryPlatform(false, lang);
  mem.platform.copyText = async () => {};
  const store = new AppStore(mem.platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  store.hostCommand = (async () => ({ lines, path: "/x" })) as never;
  const host = {
    id: "h1",
    name: "pc",
    status: "online",
    hostInfo: { daemonVersion: "x", features: ["logs"] },
    sessions: [],
  } as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <HostLogs store={store} host={host} />
    </TContext.Provider>,
  );
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: WORDS[lang].copy }));
  });
  await settleMaybe(() => store.getState().notices.length > 0);
  return store.getState().notices.map((n) => n.text);
}

describe("host-logs-count-ui: the toast after copying the host's log lines counts them in the right form (#4599)", () => {
  for (const lang of ["en", "pt-BR"] as const) {
    test(`${lang}: one line is singular`, async () => {
      expect(await copied(lang, ["a"])).toEqual([WORDS[lang].one]);
    });

    test(`${lang}: two lines are plural`, async () => {
      expect(await copied(lang, ["a", "b"])).toEqual([WORDS[lang].two]);
    });
  }
});
