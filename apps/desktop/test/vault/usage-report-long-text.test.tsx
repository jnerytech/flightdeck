import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { UsageLog } = await import("../../src/features/vault/usage-log.tsx");
const { VaultReport } = await import("../../src/features/vault/vault-report.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(20_000);
afterEach(cleanup);

/**
 * #5191: the Usage and Report tabs show text a host or a person wrote (a purpose, an action, a reason, a
 * secret's name). With no break class, a long word is a flex item that cannot shrink, and at 360 px the
 * row runs past the screen. happy-dom has no layout, so the test reads the classes: overflow-wrap is
 * inherited, so a break class on the element or on any ancestor covers the text.
 */
const LONG = `long-${"x".repeat(80)}`;
// `break-words` is left out on purpose: it does not shrink the min-content width of a flex item, so a long
// word in a flex row still overflows. `wrap-anywhere` and `break-all` do.
const BREAKS = /\b(?:wrap-anywhere|break-all)\b/;

/** The element or one of its ancestors breaks a long word. */
const breaks = (element: Element | null) => {
  for (let at: Element | null = element; at; at = at.parentElement) {
    if (BREAKS.test(at.className)) return true;
  }
  return false;
};

const WORDS = {
  en: { usage: "Usage log", decisions: "Vault decisions", table: "Vault uses by secret" },
  "pt-BR": {
    usage: "Registro de uso",
    decisions: "Decisões do cofre",
    table: "Usos do cofre por segredo",
  },
} as const;

function makeStore(language: "en" | "pt-BR") {
  const store = new AppStore(memoryPlatform(false, language).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["actions"] }]);
  return store;
}

describe.each(["en", "pt-BR"] as const)(
  "vault Usage and Report tabs at 360 px (%s)",
  (language) => {
    const words = WORDS[language];

    test("a usage line breaks a long purpose, action and name inside itself", () => {
      const store = makeStore(language);
      store.usage.recordUsed("h1", {
        type: "vault.used",
        secretId: LONG,
        purpose: LONG,
        requester: "claude",
        action: LONG,
        at: "2026-10-30T18:04:05.000Z",
      });
      render(
        <TContext.Provider value={store.i18n.t}>
          <UsageLog store={store} />
        </TContext.Provider>,
      );
      const line = screen.queryByRole("list", { name: words.usage })?.querySelector("li") ?? null;
      expect(line).not.toBeNull();
      expect(breaks(line)).toBe(true);
    });

    test("the usage filters keep to their box", () => {
      const store = makeStore(language);
      render(
        <TContext.Provider value={store.i18n.t}>
          <UsageLog store={store} />
        </TContext.Provider>,
      );
      const selects = Array.from(document.querySelectorAll("select"));
      expect(selects.length).toBe(2);
      expect(selects.every((one) => /\bmax-w-full\b/.test(one.className))).toBe(true);
    });

    test("the report breaks a long secret name, action and reason inside the tab", async () => {
      const store = makeStore(language);
      store.hostCommand = (async (_host: string, type: string) => {
        if (type === "vault.decisions") {
          return {
            decisions: [
              {
                id: "d1",
                at: "2026-10-30T18:04:05.000Z",
                secretId: LONG,
                requester: "claude",
                purpose: "ssh",
                action: LONG,
                host: "pc",
                project: null,
                session: null,
                ruleId: null,
                decision: "deny",
                outcome: "denied",
                approver: null,
                reason: LONG,
              },
            ],
          };
        }
        return { rows: [{ secretId: LONG, requester: "claude", outcome: "denied", count: 1 }] };
      }) as never;
      render(
        <TContext.Provider value={store.i18n.t}>
          <VaultReport store={store} />
        </TContext.Provider>,
      );
      await act(async () => {});
      await settleMaybe(
        () =>
          screen.queryByRole("table", { name: words.table }) !== null &&
          screen.queryByRole("list", { name: words.decisions }) !== null,
        3000,
      );
      const cell =
        screen.queryByRole("table", { name: words.table })?.querySelector("tbody td") ?? null;
      const decision =
        screen.queryByRole("list", { name: words.decisions })?.querySelector("li") ?? null;
      expect(cell).not.toBeNull();
      expect(decision).not.toBeNull();
      const header =
        screen.queryByRole("table", { name: words.table })?.querySelector("thead th") ?? null;
      expect(header).not.toBeNull();
      // The column titles keep their words whole: only the text a person or a host wrote breaks.
      expect({ cell: breaks(cell), decision: breaks(decision), header: breaks(header) }).toEqual({
        cell: true,
        decision: true,
        header: false,
      });
    });

    test("the report's host select keeps to its box", async () => {
      const store = makeStore(language);
      seedHosts(store, [
        { id: "h1", name: LONG, online: true, features: ["actions"] },
        { id: "h2", name: "second", online: true, features: ["actions"] },
      ]);
      store.hostCommand = (async () => ({ rows: [], decisions: [] })) as never;
      render(
        <TContext.Provider value={store.i18n.t}>
          <VaultReport store={store} />
        </TContext.Provider>,
      );
      await act(async () => {});
      const select = document.querySelector("select");
      expect(select).not.toBeNull();
      expect(/\bmax-w-full\b/.test(select?.className ?? "")).toBe(true);
    });
  },
);
