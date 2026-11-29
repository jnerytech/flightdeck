import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform, seedHosts } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
// Loaded after the DOM exists: react-dom and Testing Library read it on import.
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { AutomationsPage } = await import("../../src/features/automations/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

type Lang = "en" | "pt-BR";

const WORDS = {
  en: {
    row: "Automation nightly",
    turnOn: "Turn on",
    history: "History of nightly",
    removeOf: "Delete nightly",
    confirmRemove: "Delete",
  },
  "pt-BR": {
    row: "Automação nightly",
    turnOn: "Ligar",
    history: "Histórico de nightly",
    removeOf: "Excluir nightly",
    confirmRemove: "Excluir",
  },
} as const;

const AUTOMATION = {
  id: "a1",
  projectId: "p1",
  name: "nightly",
  enabled: true,
  trigger: { type: "cron", expr: "0 9 * * 1-5", tz: "UTC" },
  action: { type: "start_workflow", workflow: "feature" },
  maxRunsPerDay: 10,
  allowExternalAuthors: false,
  createdAt: "2026-11-21T10:00:00.000Z",
};

/**
 * #5051: the banner's Try again re-sends a command and drops its answer, and a turn on or a delete it repeats later
 * would run unseen, without the question. The page answers a refusal by itself (the control comes back on), so its
 * four row commands must not raise the banner's.
 */
describe.each(["en", "pt-BR"] as const)(
  "the Automations page row commands are sent with the banner retry off (%s)",
  (lang) => {
    const w = WORDS[lang];

    /** The page on a host that answers every command; `sent` collects the options of each command. */
    async function page(enabled: boolean) {
      const store = new AppStore(memoryPlatform(false, lang as Lang).platform, {
        baseDelayMs: 600_000,
      });
      await store.i18n.setLang(lang);
      seedHosts(store, [{ id: "h1", name: "pc", online: true, features: ["automations"] }]);
      const sent: Record<string, unknown> = {};
      store.hostCommand = (async (
        _host: string,
        type: string,
        _payload: unknown,
        opts?: unknown,
      ) => {
        sent[type] = opts;
        if (type === "automation.list") return { automations: [{ ...AUTOMATION, enabled }] };
        if (type === "workflow.list") return { workflows: [] };
        if (type === "automation.toggle") return { ...AUTOMATION, enabled: !enabled };
        if (type === "automation.runs") return { runs: [] };
        return { automations: [] };
      }) as never;
      render(<AutomationsPage store={store} hostId="h1" projectId="p1" projectName="app" />);
      await act(async () => {});
      expect(await settleMaybe(() => screen.queryByRole("switch", { name: w.row }) !== null)).toBe(
        true,
      );
      return sent;
    }
    const press = async (name: string) => {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name }));
      });
    };

    test("turning off sends automation.toggle with the banner retry off", async () => {
      const sent = await page(true);
      await act(async () => {
        fireEvent.click(screen.getByRole("switch", { name: w.row }));
      });
      expect(await settleMaybe(() => "automation.toggle" in sent)).toBe(true);
      expect(sent["automation.toggle"]).toEqual({ retry: false });
    });

    test("a confirmed turn on sends automation.toggle with the banner retry off", async () => {
      const sent = await page(false);
      await act(async () => {
        fireEvent.click(screen.getByRole("switch", { name: w.row }));
      });
      await press(w.turnOn);
      expect(await settleMaybe(() => "automation.toggle" in sent)).toBe(true);
      expect(sent["automation.toggle"]).toEqual({ retry: false });
    });

    test("History sends automation.runs with the banner retry off", async () => {
      const sent = await page(true);
      await press(w.history);
      expect(await settleMaybe(() => "automation.runs" in sent)).toBe(true);
      expect(sent["automation.runs"]).toEqual({ retry: false });
    });

    test("a confirmed Delete sends automation.remove with the banner retry off", async () => {
      const sent = await page(true);
      await press(w.removeOf);
      await press(w.confirmRemove);
      expect(await settleMaybe(() => "automation.remove" in sent)).toBe(true);
      expect(sent["automation.remove"]).toEqual({ retry: false });
    });
  },
);
