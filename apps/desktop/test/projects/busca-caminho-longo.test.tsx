import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { readStyles } from "../../../../scripts/lib/styles/styles-source.ts";
import { liveScreen, registerDom } from "../dom.ts";
import { fakeHostStore } from "../fake-host.ts";
import { settle } from "../wait.ts";

registerDom();
const { act, cleanup, fireEvent, render, within } = await import("@testing-library/react");
const screen = liveScreen(within);
const { FindProjects } = await import("../../src/features/projects/find-projects.tsx");
const { TContext } = await import("../../src/i18n/context.tsx");

setDefaultTimeout(30_000);
afterEach(cleanup);

const css = readStyles(join(import.meta.dir, "../../src/styles.css"));
/** The body of one `@utility` block. */
const utility = (name: string) => {
  const start = css.indexOf(`@utility ${name} {`);
  return start < 0 ? "" : css.slice(start, css.indexOf("}", start) + 1);
};

const LONG =
  "/home/someone/work/clients/a-very-long-organisation-name/a-very-long-repository-name-v2";
const WORDS = {
  en: { open: "Find my projects", scan: "Scan allowed folders" },
  "pt-BR": { open: "Achar meus projetos", scan: "Procurar nas pastas permitidas" },
};

// Issue #4947: at 360 px a long repository path ran past the dialog, as the project path of a row did before.
describe.each(["en", "pt-BR"] as const)(
  "find my projects: a long repository path (%s)",
  (language) => {
    test("the path breaks inside the dialog instead of running past it", async () => {
      const host = await fakeHostStore(
        {
          "projects.scan": () => ({
            repos: [{ name: "r", path: LONG, root: "/home" }],
            truncated: false,
          }),
          "project.list": () => ({ projects: [], maxParallelRuns: 3 }),
        },
        { hostId: "h1", language },
      );
      host.store.i18n.start();
      render(
        <TContext.Provider value={host.store.i18n.t}>
          <FindProjects store={host.store} hostId="h1" onAdded={() => {}} />
        </TContext.Provider>,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: WORDS[language].open }));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: WORDS[language].scan }));
      });
      await settle(() => screen.queryByText(LONG) !== null, 1500, "the repository found");
      const path = screen.queryByText(LONG);
      const body = utility("check-path");
      expect({
        classed: path?.classList.contains("check-path") ?? false,
        breaksLongWords: /overflow-wrap: anywhere/.test(body),
        shrinks: /min-width: 0/.test(body),
      }).toEqual({ classed: true, breaksLongWords: true, shrinks: true });
    });
  },
);
