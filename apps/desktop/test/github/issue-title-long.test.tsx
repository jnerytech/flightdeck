import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { memoryPlatform } from "../fixtures.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { AppStore } = await import("../../src/lib/app-store.ts");
const { TContext } = await import("../../src/i18n/context.tsx");
const { StartFromGithub } = await import("../../src/features/projects/start-from-github.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));
/** The body of one `@utility` block. */
const utility = (name: string) => {
  const start = css.indexOf(`@utility ${name} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start) + 1);
};

const REPO = "acme/api";
const TITLE = "Crash when opening https://example.com/".concat("very-long-path-segment-".repeat(6));
const OPEN = { en: "Start from GitHub", "pt-BR": "Começar pelo GitHub" };

// Issue #5198: a repository name breaks inside the dialog (#4961), but the title of an issue, which GitHub
// supplies, ran past it at 360 px. happy-dom has no layout: the rule is the class and its stylesheet body.
describe.each(["en", "pt-BR"] as const)(
  "start from GitHub: a long issue title (%s)",
  (language) => {
    test("the title breaks inside the dialog instead of running past it", async () => {
      const store = new AppStore(memoryPlatform(false, language).platform, {
        baseDelayMs: 600_000,
      });
      store.i18n.start();
      store.hostRequest = (async (_host: string, type: string) =>
        type === "github.repos"
          ? {
              ok: true,
              data: {
                repos: [
                  {
                    name: REPO,
                    description: "",
                    private: false,
                    url: "u",
                    updatedAt: "2026-10-01",
                  },
                ],
              },
            }
          : {
              ok: true,
              data: {
                issues: [
                  {
                    ref: `github:${REPO}#7`,
                    id: "7",
                    title: TITLE,
                    body: "",
                    url: "u",
                    author: "someone",
                    labels: [],
                    external: false,
                    createdAt: "2026-10-01",
                  },
                ],
              },
            }) as typeof store.hostRequest;
      render(
        <TContext.Provider value={store.i18n.t}>
          <StartFromGithub store={store} hostId="h" onStarted={() => {}} />
        </TContext.Provider>,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: OPEN[language] }));
      });
      await settle(() => screen.queryByText(REPO) !== null, 1500, "the repository listed");
      await act(async () => {
        const radio = screen.queryByText(REPO)?.closest("label")?.querySelector("input");
        if (radio) fireEvent.click(radio);
      });
      const shown = `#7 ${TITLE}`;
      await settle(() => screen.queryByText(shown) !== null, 1500, "the issue listed");
      const body = utility("check-path");
      expect({
        classed: screen.queryByText(shown)?.classList.contains("check-path") ?? false,
        breaksLongWords: /overflow-wrap: anywhere/.test(body),
        shrinks: /min-width: 0/.test(body),
      }).toEqual({ classed: true, breaksLongWords: true, shrinks: true });
    });
  },
);
