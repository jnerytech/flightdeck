import { afterEach, describe, expect, test } from "bun:test";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { WorkflowTemplates } = await import("../../src/features/workflows/workflow-templates.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

afterEach(cleanup);

// One word each, no space: the only way to fit a narrow window is to break inside it.
const PATH = `.flightdeck/workflows/${"post-mortem-of-a-failed-run-".repeat(3)}template.yaml`;
const BRANCH = `flightdeck/add-workflow-${"post-mortem-of-a-failed-run-".repeat(2)}1732890000`;
const BREAKS = /\b(?:wrap-anywhere|break-all|break-words)\b/;

const TEMPLATE = {
  id: "post-mortem",
  title: { en: "Post-mortem", "pt-BR": "Post-mortem" },
  description: { en: "Writes one.", "pt-BR": "Escreve um." },
  limits: { en: "Tries 3 times.", "pt-BR": "Tenta 3 vezes." },
  persona: "dev",
  inputs: ["run"],
  path: PATH,
  yaml: "name: Post-mortem\n",
  checkFilled: true,
};

describe.each(["en", "pt-BR"] as const)(
  "modelos-wrap-ui: the open template's long text breaks inside the dialog (#5114, %s)",
  (language) => {
    async function open() {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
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
      store.hostCommand = (async (_host: string, type: string) =>
        type === "workflow.template.add"
          ? { branch: BRANCH, url: "https://example.com/pr/1" }
          : { templates: [TEMPLATE] }) as never;
      const t = store.i18n.t;
      render(
        <TContext.Provider value={t}>
          <WorkflowTemplates store={store} hostId="h1" projectId="p1" />
        </TContext.Provider>,
      );
      await act(async () => {
        fireEvent.click(
          screen.queryByRole("button", { name: t("workflowsUi.templates.open") }) as HTMLElement,
        );
      });
      await settle(() => screen.queryAllByRole("button", { name: /Post-mortem/ }).length > 0);
      await act(async () => {
        fireEvent.click(screen.queryAllByRole("button", { name: /Post-mortem/ })[0] as HTMLElement);
      });
      return t;
    }

    test("the file path breaks", async () => {
      const t = await open();
      const path = screen.queryByText(t("workflowsUi.templates.path", { path: PATH }));
      expect({
        shown: path !== null,
        breaks: BREAKS.test(path?.getAttribute("class") ?? ""),
      }).toEqual({ shown: true, breaks: true });
    });

    test("the branch of an added template breaks", async () => {
      const t = await open();
      for (const label of ["add", "addGo"] as const) {
        await act(async () => {
          fireEvent.click(
            screen.queryByRole("button", {
              name: t(`workflowsUi.templates.${label}` as never),
            }) as HTMLElement,
          );
        });
      }
      const text = t("workflowsUi.templates.added", { branch: BRANCH });
      await settle(() => screen.queryByText(text) !== null);
      expect(BREAKS.test(screen.queryByText(text)?.getAttribute("class") ?? "")).toBe(true);
    });
  },
);
