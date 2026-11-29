import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settleMaybe } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { WorkflowsPage } = await import("../../src/features/workflows/page.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

// Issue #4968: a refused Trust or Add raised the banner's Try again, which sends the command again and
// drops the answer, so the page never learned that it worked. The page has its own way to try again.
type Lang = "en" | "pt-BR";
const WORDS = {
  en: {
    trust: "Trust feature",
    confirm: "Trust",
    open: "Add from a template",
    show: "Show Alert fixer",
    add: "Add to the project",
    go: "Open the pull request",
  },
  "pt-BR": {
    trust: "Confiar em feature",
    confirm: "Confiar",
    open: "Adicionar de um modelo",
    show: "Ver Corretor de alertas",
    add: "Adicionar ao projeto",
    go: "Abrir o pull request",
  },
} as const;

const WORKFLOW = { name: "feature", hash: "h", trusted: false, checks: ["bun test"], errors: [] };
const TEMPLATE = {
  id: "alert-fixer",
  title: { en: "Alert fixer", "pt-BR": "Corretor de alertas" },
  description: { en: "Fixes one alert.", "pt-BR": "Corrige um alerta." },
  limits: { en: "Tries 3 times.", "pt-BR": "Tenta 3 vezes." },
  persona: "dev",
  inputs: ["alert"],
  path: ".flightdeck/workflows/alert-fixer.yaml",
  yaml: "name: Alert fixer\n",
  checkFilled: true,
};

/** The page over a host that offers Add and refuses Trust and Add; gives the options each command was sent with. */
async function page(lang: Lang) {
  const store = new AppStore(memoryPlatform(false, lang).platform, { baseDelayMs: 600_000 });
  store.i18n.start();
  (store as unknown as { update(p: object): void }).update({
    hosts: [
      {
        id: "h1",
        name: "alfa",
        url: "ws://x",
        token: "",
        status: "online",
        info: null,
        hostInfo: { daemonVersion: "x", features: ["workflowTemplateAdd"], near: true },
        incompatibility: null,
        daemonUpdate: null,
        sessions: [],
      },
    ],
  });
  const options = new Map<string, string>();
  store.hostCommand = (async (_host: string, type: string, _payload: unknown, opts?: unknown) => {
    options.set(type, JSON.stringify(opts ?? null));
    if (type === "workflow.list") return { workflows: [WORKFLOW] };
    if (type === "workflow.templates") return { templates: [TEMPLATE] };
    return null;
  }) as never;
  render(
    <TContext.Provider value={store.i18n.t}>
      <WorkflowsPage store={store} hostId="h1" projectId="p1" projectName="app" />
    </TContext.Provider>,
  );
  await act(async () => {});
  return options;
}

const button = (name: string) => screen.queryByRole("button", { name });
async function press(name: string) {
  expect(await settleMaybe(() => button(name) !== null, 3000)).toBe(true);
  await act(async () => void fireEvent.click(button(name) as HTMLElement));
}

describe.each(["en", "pt-BR"] as const)(
  "a refused command has no banner Try again (%s)",
  (lang) => {
    const w = WORDS[lang];

    test("Trust is sent without the banner's retry", async () => {
      const options = await page(lang);
      await press(w.trust);
      await press(w.confirm);
      await settleMaybe(() => options.has("workflow.trust"), 1000);
      expect(options.get("workflow.trust")).toBe('{"retry":false}');
    });

    test("Add from a template is sent without the banner's retry", async () => {
      const options = await page(lang);
      await press(w.open);
      await press(w.show);
      await press(w.add);
      await press(w.go);
      await settleMaybe(() => options.has("workflow.template.add"), 1000);
      expect(options.get("workflow.template.add")).toBe('{"retry":false}');
    });
  },
);
